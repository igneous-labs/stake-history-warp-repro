import { afterAll, test, describe } from "vitest";
import {
  type AccountInfoBase,
  type SolanaRpcResponse,
  type Rpc,
  type SolanaRpcApi,
  createRpc,
  createJsonRpcApi,
  createDefaultRpcTransport,
} from "@solana/kit";
import { svcUp, svcDown, type Svc, type SvcToPortsToUrl } from "common";

type SurfpoolRpcApiExt = {
  surfnet_setAccount(
    addr: string, // Address
    account: Omit<AccountInfoBase, "space"> & {
      data: string; // hex-encoded
    } & {
      rentEpoch: number; // this should be bigint as string to avoid loss of precision?
    }
  ): SolanaRpcResponse<null>;

  surfnet_timeTravel(params: { absoluteEpoch: number }): {
    absoluteSlot: number;
    epoch: number;
    // other fields but we dont care
  };
};

type SurfpoolRpcApi = SolanaRpcApi & SurfpoolRpcApiExt;

function sprpc(url: string): Rpc<SurfpoolRpcApi> {
  return createRpc({
    api: createJsonRpcApi({
      responseTransformer: (r) => (r as any).result,
    }),
    transport: createDefaultRpcTransport({ url }),
  });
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
    return sprpc(`http://${svc.svcs.surfpool[8899]}`);
  };

  afterAll(async () => {
    // Note: surfpool docker takes a couple secs to gracefully shutdown
    await Promise.all(SVCS.map(svcDown));
  });

  test("no timetravel success", async () => {
    const rpc = await nextSp();
    console.log(await rpc.getEpochInfo().send());
    console.log(ctr);
  });
});
