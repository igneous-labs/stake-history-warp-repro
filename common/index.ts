import { $ } from "bun";
import {
  address,
  appendTransactionMessageInstructions,
  blockhash,
  compileTransaction,
  createNoopSigner,
  createTransactionMessage,
  getBase64EncodedWireTransaction,
  pipe,
  setTransactionMessageFeePayer,
  setTransactionMessageLifetimeUsingBlockhash,
  type AccountInfoBase,
  type AccountInfoWithBase64EncodedData,
  type AccountInfoWithPubkey,
  type Address,
  type Base64EncodedWireTransaction,
  type Instruction,
  type Rpc,
  type RpcSimulateTransactionResult,
  type SolanaRpcApi,
  type SolanaRpcResponse,
} from "@solana/kit";
import { getMergeInstruction } from "@solana-program/stake";
import { parse } from "lossless-json";
import { file } from "bun";

// docker compose shell utils

export type SvcTo<T> = Record<string, T>;

export type SvcToPorts<A extends readonly number[]> = SvcTo<A>;

export type SvcToPortsToUrl = SvcTo<Record<number, string>>;

export type ResolveSvcToPortsToUrl<
  A extends readonly number[],
  R extends SvcToPorts<A>
> = {
  [Svc in keyof R]: {
    [Port in keyof R[Svc]]: string;
  };
};

export type SvcVars = {
  projName: string;
  dockerComposePath: string;
};

export type Svc<U extends SvcToPortsToUrl> = SvcVars & {
  svcs: U;
};

export async function svcUp<
  A extends readonly number[],
  R extends SvcToPorts<A>
>(
  vars: SvcVars,
  svcToPorts: R,
  env: Record<string, string> = {}
): Promise<Svc<ResolveSvcToPortsToUrl<A, R>>> {
  await composeUp(vars, env);
  const { projName } = vars;
  const svcs = Object.fromEntries(
    await Promise.all(
      Object.entries(svcToPorts).map(async ([svc, ports]) => {
        const svcVal = Object.fromEntries(
          await Promise.all(
            ports.map(async (port) => {
              const addr = await getSvcAddr(projName, svc, port);
              return [port, addr];
            })
          )
        );
        return [svc, svcVal];
      })
    )
  );
  return { ...vars, svcs };
}

export async function svcDown({
  projName,
  dockerComposePath,
}: SvcVars): Promise<void> {
  // const r = await sh(`docker compose -p ${projName} logs`);
  // console.log("compose logs:");
  // console.log(r.text());
  await sh(`docker compose -p ${projName} -f ${dockerComposePath} down -v`);
}

async function composeUp(
  { projName, dockerComposePath }: SvcVars,
  env: Record<string, string>
): Promise<void> {
  const envPrefix = Object.entries(env)
    .map(([k, v]) => `${k}='${v}'`)
    .join(" ");
  await sh(
    `${envPrefix} docker compose -p ${projName} -f ${dockerComposePath} up -d --wait`
  );
}

/**
 *
 *
 * @param projName
 * @param svc
 * @param port
 * @returns should be of form `0.0.0.0:${port}`
 */
async function getSvcAddr(
  projName: string,
  svc: string,
  port: number
): Promise<string> {
  const MAX_ATTEMPTS = 5;
  for (let i = 0; i < MAX_ATTEMPTS; i++) {
    const r = await sh(`docker compose -p ${projName} port ${svc} ${port}`);
    return r.text().trim();
  }
  throw new Error(`Failed to get svc addr after ${MAX_ATTEMPTS} attempts`);
}

/**
 *
 * @param cmd
 * @returns
 * @throws if shell command did not exit with code 0
 */
async function sh(cmd: string): Promise<$.ShellOutput> {
  // bun $ is designed for inline `` strings.
  // need to use this syntax for preformatted strings
  const r = await $`${{ raw: cmd }}`.quiet();
  if (r.exitCode !== 0) {
    throw new Error(`exit ${r.exitCode}.\n${r.text()}`);
  }
  return r;
}

// transaction utils

type MergeStakeAccs = Omit<
  Parameters<typeof getMergeInstruction>[0],
  "stakeHistory" | "stakeAuthority"
> & { stakeAuthority: Address };

export async function mergeStakeAccsFixtures(): Promise<MergeStakeAccs> {
  const [d, s, a] = await Promise.all(
    ["dst-stake", "src-stake", "merge-auth"].map(readTestFixturesAddr)
  );

  return {
    destinationStake: d!,
    sourceStake: s!,
    stakeAuthority: a!,
  };
}

export async function simMergeStake(
  rpc: Rpc<SolanaRpcApi>,
  accs: MergeStakeAccs
): Promise<SolanaRpcResponse<RpcSimulateTransactionResult>> {
  const ix = getMergeInstruction({
    ...accs,
    stakeAuthority: createNoopSigner(accs.stakeAuthority),
    stakeHistory: address("SysvarStakeHistory1111111111111111111111111"),
  });
  const tx = ixsToSimTx(accs.stakeAuthority, [ix]);
  const res = await rpc
    .simulateTransaction(tx, {
      encoding: "base64",
      sigVerify: false,
      replaceRecentBlockhash: true,
    })
    .send();
  // as any: only type error is on one field due to overloading
  // ```
  // The types of 'value.loadedAccountsDataSize' are incompatible between these types.
  // Type 'number | undefined' is not assignable to type 'number | null'.
  // Type 'undefined' is not assignable to type 'number | null'.
  // ```
  return res as any;
}

/**
 * Creates a simulatable transaction from the list of instructions
 *
 * - blockhash = null blockhash
 *
 * @param payer
 * @param ix
 * @returns
 */
function ixsToSimTx(
  payer: Address,
  ixs: Array<Instruction>
): Base64EncodedWireTransaction {
  return pipe(
    createTransactionMessage({ version: 0 }),
    (txm) => appendTransactionMessageInstructions(ixs, txm),
    (txm) => setTransactionMessageFeePayer(payer, txm),
    (txm) =>
      setTransactionMessageLifetimeUsingBlockhash(
        {
          blockhash: blockhash("11111111111111111111111111111111"),
          lastValidBlockHeight: 0n,
        },
        txm
      ),
    compileTransaction,
    getBase64EncodedWireTransaction
  );
}

// test-fixtures utils

// typescript is a joke
type Mutable<T> = {
  -readonly [P in keyof T]: T[P];
};

export type FixtureAcc = Mutable<
  AccountInfoWithPubkey<
    Mutable<AccountInfoBase> & Mutable<AccountInfoWithBase64EncodedData>
  >
>;

export const TEST_FIXTURES_DIR = `${import.meta.dirname}/../test-fixtures`;

function testFixturesAccPath(name: string): string {
  return `${TEST_FIXTURES_DIR}/${name}.json`;
}

export async function readTestFixturesAccPath(
  path: string
): Promise<FixtureAcc> {
  return parse(await file(path).text()) as FixtureAcc;
}

export async function readTestFixturesAcc(name: string): Promise<FixtureAcc> {
  return await readTestFixturesAccPath(testFixturesAccPath(name));
}

export async function readTestFixturesAddr(name: string): Promise<Address> {
  return (await readTestFixturesAcc(name)).pubkey;
}

// RPC utils

export type StakeHistoryEntry = {
  activating: bigint;
  deactivating: bigint;
  effective: bigint;
};

export type StakeHistoryJsonParsed = {
  type: "stakeHistory";
  info: Array<{ epoch: bigint; stakeHistory: StakeHistoryEntry }>;
};

export async function fetchStakeHistory(
  rpc: Rpc<SolanaRpcApi>
): Promise<StakeHistoryJsonParsed> {
  return (
    (
      await rpc
        .getAccountInfo(
          address("SysvarStakeHistory1111111111111111111111111"),
          { encoding: "jsonParsed" }
        )
        .send()
    ).value!.data as any
  ).parsed;
}

// other utils

/**
 * Convert a decimal epoch to an (epoch, slot) pair
 *
 * @param decEpoch
 * @returns
 */
export function decEpoch(decEpoch: number): {
  absoluteEpoch: number;
  absoluteSlot: number;
} {
  return {
    absoluteEpoch: Math.floor(decEpoch),
    absoluteSlot: Math.floor(decEpoch * 432_000),
  };
}
