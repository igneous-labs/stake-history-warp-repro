/**
 * Overrides a stake account with desired data
 *
 * Example usage:
 *
 * ```sh
 * cd common/
 * cat ../test-fixtures/stake-merge-left-0.json | xargs -0 bun scripts/override-stake-acc.ts
 * ```
 */

import {
  type Base64EncodedBytes,
  getBase64Codec,
  type Lamports,
} from "@solana/kit";
import {
  getStakeStateV2Codec,
  stakeStateV2,
  type Meta,
  type Delegation,
} from "@solana-program/stake";
import { parse, stringify } from "lossless-json";
import type { FixtureAcc } from "..";

const U64_MAX = 18_446_744_073_709_551_615n;

/**
 * Edit these to desired changes
 */
const META_OVERRIDES: Partial<Meta> = {
  rentExemptReserve: 2282880n,
};
const DELEGATION_OVERRIDES: Partial<Delegation> = {
  stake: 1_000_000_000n,
  activationEpoch: 0n,
  deactivationEpoch: U64_MAX,
};

const STAKE_CODEC = getStakeStateV2Codec();
const B64 = getBase64Codec();

function main() {
  const [_node, _script, jsonStr] = process.argv;

  if (!jsonStr) {
    console.log("Usage: SCRIPT <stake-acc-account-json-str>");
    return;
  }

  const acc = parse(jsonStr) as FixtureAcc;

  const accData = B64.encode(acc.account.data[0]);
  const stake = STAKE_CODEC.decode(accData);
  if (stake.__kind !== "Stake") {
    throw new Error("only works with StakeStateV2.state = Stake");
  }

  const newStake = stakeStateV2("Stake", [
    { ...stake.fields[0], ...META_OVERRIDES },
    {
      ...stake.fields[1],
      delegation: { ...stake.fields[1].delegation, ...DELEGATION_OVERRIDES },
    },
    stake.fields[2],
  ]);
  const lamports =
    BigInt(newStake.fields[1].delegation.stake) +
    BigInt(newStake.fields[0].rentExemptReserve);

  acc.account.data[0] = B64.decode(
    STAKE_CODEC.encode(newStake)
  ) as Base64EncodedBytes;
  acc.account.lamports = lamports as Lamports;

  console.log(stringify(acc, null, 2));
}

main();
