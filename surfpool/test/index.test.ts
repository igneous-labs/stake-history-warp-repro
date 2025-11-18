import { afterAll, test, describe, expect } from "bun:test";
import {
  type AccountInfoBase,
  type SolanaRpcResponse,
  type Rpc,
  type SolanaRpcApi,
  createRpc,
  createJsonRpcApi,
  createDefaultRpcTransport,
  type Address,
  getBase64Encoder,
  pipe,
} from "@solana/kit";
import {
  svcUp,
  svcDown,
  type Svc,
  type SvcToPortsToUrl,
  simMergeStake,
  readTestFixturesAddr,
  TEST_FIXTURES_DIR,
  type FixtureAcc,
  readTestFixturesAccPath,
  fetchStakeHistory,
} from "common";
import { Glob } from "bun";

type SurfnetSetAccount = Omit<AccountInfoBase, "space" | "lamports"> & {
  data: string; // hex-encoded
  // these should be bigint as string to avoid loss of precision
  // but dont want to deal with bigint lossless conversion rn
  rentEpoch: number;
  lamports: number;
};

type SurfpoolRpcApiExt = {
  surfnet_setAccount(
    addr: string, // Address
    account: SurfnetSetAccount
  ): SolanaRpcResponse<null>;

  surfnet_timeTravel(
    params: { absoluteEpoch: number } | { absoluteSlot: number }
  ): {
    absoluteSlot: number;
    epoch: number;
    // other fields but we dont care
  };
};

type SurfpoolRpcApi = SolanaRpcApi & SurfpoolRpcApiExt;

type JsonRpcErr<E> = {
  // also `jsonrpc` and `id` fields but we dont care abt those
  result: never;
  error: {
    code: number;
    message?: string | null;
    data: E;
  };
};

type JsonRpcOk<T> = {
  // also `jsonrpc` and `id` fields but we dont care abt those
  result: T;
  error: never;
};

export type JsonRpcResp<T, E> = JsonRpcOk<T> | JsonRpcErr<E>;

function isJsonRpcResp<T>(r: unknown): r is JsonRpcResp<T, any> {
  return (r as any).jsonrpc === "2.0";
}

function isJsonRpcErr<T, E>(r: JsonRpcResp<T, E>): r is JsonRpcErr<E> {
  return r.error != null;
}

function sprpc(url: string): Rpc<SurfpoolRpcApi> {
  return createRpc({
    api: createJsonRpcApi({
      responseTransformer: (r) =>
        pipe(
          r,
          (r) => {
            if (!isJsonRpcResp(r)) {
              console.error(r);
              throw new Error("invalid JSON rpc response", { cause: r });
            }
            return r;
          },
          (r) => {
            if (isJsonRpcErr(r)) {
              console.error(r);
              throw new Error("JSON RPC Err", { cause: r });
            }
            return r.result;
          }
        ),
    }),
    transport: createDefaultRpcTransport({ url }),
  });
}

function toSurfnetAccount({
  pubkey,
  account: { executable, lamports, owner, data },
}: FixtureAcc): [Address, SurfnetSetAccount] {
  return [
    pubkey,
    {
      executable,
      lamports: Number(lamports),
      owner,
      data: getBase64Encoder().encode(data[0]).toHex(),
      rentEpoch: 0, // should be u64::MAX but avoid json issues
    },
  ];
}

function decEpoch(decEpoch: number): {
  absoluteEpoch: number;
  absoluteSlot: number;
} {
  return {
    absoluteEpoch: Math.floor(decEpoch),
    absoluteSlot: Math.floor(decEpoch * 432_000),
  };
}

async function timeTravel(
  rpc: Rpc<SurfpoolRpcApi>,
  toEpoch: number
): Promise<void> {
  // FIXME: uncomment absoluteSlot to see surfpool crash
  const {
    absoluteEpoch,
    // absoluteSlot,
  } = decEpoch(toEpoch);
  await Promise.all([
    rpc.surfnet_timeTravel({ absoluteEpoch }).send(),
    // rpc.surfnet_timeTravel({ absoluteSlot }).send(),
  ]);
}

const SVC_TO_PORTS = {
  surfpool: [8899],
} as const;

const DOCKER_COMPOSE_PATH = `${
  import.meta.dir
}/../../docker-compose-surfpool.yml`;

describe("surfpool", () => {
  const SVCS: Svc<SvcToPortsToUrl>[] = [];

  let ctr = 0;

  const nextProjName = () => `surfpool-${ctr++}`;

  const nextSp = async () => {
    const svc = await svcUp(
      { projName: nextProjName(), dockerComposePath: DOCKER_COMPOSE_PATH },
      SVC_TO_PORTS
    );
    SVCS.push(svc);

    const rpc = sprpc(`http://${svc.svcs.surfpool[8899]}`);

    const allJsonFixtures = new Glob(`${TEST_FIXTURES_DIR}/*.json`).scan();

    const upsertPromises: Promise<void>[] = [];
    for await (const path of allJsonFixtures) {
      upsertPromises.push(
        (async () => {
          const fixture = await readTestFixturesAccPath(path);
          const [addr, acc] = toSurfnetAccount(fixture);
          await rpc.surfnet_setAccount(addr, acc).send();
        })()
      );
    }
    await Promise.all(upsertPromises);

    return rpc;
  };

  afterAll(
    async () => {
      // Note: surfpool docker takes a couple secs to gracefully shutdown
      await Promise.all(SVCS.map(svcDown));
    },
    { timeout: 30_000 }
  );

  test("timetravel epoch 1 success", async () => {
    const rpc = await nextSp();

    await timeTravel(rpc, 1.5);

    const {
      value: { err, logs },
    } = await simMergeStake(rpc, {
      destinationStake: await readTestFixturesAddr("dst-stake-0"),
      sourceStake: await readTestFixturesAddr("src-stake-0"),
      stakeAuthority: await readTestFixturesAddr("merge-auth"),
    });

    expect(err).toBeNull();
    expect(logs).toMatchInlineSnapshot(`
      [
        "Program Stake11111111111111111111111111111111111111 invoke [1]",
        "Checking if destination stake is mergeable",
        "Checking if source stake is mergeable",
        "Merging stake accounts",
        "Program Stake11111111111111111111111111111111111111 success",
      ]
    `);
  });

  test("timetravel epoch 2 failure", async () => {
    const rpc = await nextSp();

    await timeTravel(rpc, 500.5);

    const {
      value: { err, logs },
    } = await simMergeStake(rpc, {
      destinationStake: await readTestFixturesAddr("dst-stake-0"),
      sourceStake: await readTestFixturesAddr("src-stake-0"),
      stakeAuthority: await readTestFixturesAddr("merge-auth"),
    });

    // FIXME: the transaction simulation passes right now because the StakeHistory sysvar
    // is an empty array despite the time travel, might not be intended.
    console.log(await fetchStakeHistory(rpc));
    console.log(await rpc.getEpochInfo().send());

    expect(err).toBeNull();

    expect(logs).toMatchInlineSnapshot(`
      [
        "Program Stake11111111111111111111111111111111111111 invoke [1]",
        "Checking if destination stake is mergeable",
        "Checking if source stake is mergeable",
        "Merging stake accounts",
        "Program Stake11111111111111111111111111111111111111 success",
      ]
    `);
  });
});
