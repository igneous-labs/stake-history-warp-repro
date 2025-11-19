import { afterAll, test, describe, expect } from "bun:test";
import { createSolanaRpc } from "@solana/kit";
import {
  svcUp,
  svcDown,
  type Svc,
  type SvcToPortsToUrl,
  simMergeStake,
  decEpoch,
  mergeStakeAccsFixtures,
  fetchStakeHistory,
} from "common";

const SVC_TO_PORTS = {
  stv: [8899],
} as const;

const DOCKER_COMPOSE_PATH = `${import.meta.dir}/../../docker-compose-stv.yml`;

const TEST_TIMEOUT = {
  timeout: 60_000,
};

type StvEnv = {
  WARP_TO_SLOT?: bigint | number;
  SP_OVERRIDE?: boolean;
};

function toRawEnv({
  WARP_TO_SLOT,
  SP_OVERRIDE,
}: StvEnv): Record<string, string> {
  const res: Record<string, string> = {};
  if (WARP_TO_SLOT != null) {
    res.WARP_TO_SLOT = WARP_TO_SLOT.toString();
  }
  if (SP_OVERRIDE) {
    res.SP_OVERRIDE = "1";
  }
  return res;
}

describe("solana-test-validator", () => {
  const SVCS: Svc<SvcToPortsToUrl>[] = [];

  let ctr = 0;

  const nextProjName = () => `stv-${ctr++}`;

  const nextStv = async (env: StvEnv) => {
    const svc = await svcUp(
      { projName: nextProjName(), dockerComposePath: DOCKER_COMPOSE_PATH },
      SVC_TO_PORTS,
      toRawEnv(env)
    );
    SVCS.push(svc);
    return createSolanaRpc(`http://${svc.svcs.stv[8899]}`);
  };

  afterAll(
    async () => {
      await Promise.all(SVCS.map(svcDown));
    },
    { timeout: 30_000 }
  );

  test.concurrent(
    "warp epoch 1 success",
    async () => {
      const rpc = await nextStv({
        WARP_TO_SLOT: decEpoch(1.5).absoluteSlot,
      });

      const {
        value: { err, logs },
      } = await simMergeStake(rpc, await mergeStakeAccsFixtures());

      // merge succeeds because both stakes are activating
      expect(err).toBeNull();
      expect(logs).toMatchInlineSnapshot(`
        [
          "Program Stake11111111111111111111111111111111111111 invoke [1]",
          "Program log: Instruction: Merge",
          "Program log: Checking if destination stake is mergeable",
          "Program log: Checking if source stake is mergeable",
          "Program log: Merging stake accounts",
          "Program Stake11111111111111111111111111111111111111 consumed 15812 of 200000 compute units",
          "Program Stake11111111111111111111111111111111111111 success",
        ]
      `);
    },
    TEST_TIMEOUT
  );

  test.concurrent(
    "warp epoch 2 failure",
    async () => {
      const rpc = await nextStv({
        WARP_TO_SLOT: decEpoch(2.5).absoluteSlot,
      });

      const {
        value: { err, logs },
      } = await simMergeStake(rpc, await mergeStakeAccsFixtures());

      const { info } = await fetchStakeHistory(rpc);
      console.log(info);

      expect(err).toMatchInlineSnapshot(`
        {
          "InstructionError": [
            0n,
            "ProgramFailedToComplete",
          ],
        }
      `);
      expect(logs).toMatchInlineSnapshot(`
      [
        "Program Stake11111111111111111111111111111111111111 invoke [1]",
        "Program log: Instruction: Merge",
        "Program log: Checking if destination stake is mergeable",
        "Program Stake11111111111111111111111111111111111111 consumed 6337 of 200000 compute units",
        "Program Stake11111111111111111111111111111111111111 failed: SBF program Panicked in src/sysvar/stake_history.rs at 113:17",
      ]
      `);
    },
    TEST_TIMEOUT
  );

  test.concurrent(
    "warp epoch 2 success stake program override",
    async () => {
      const rpc = await nextStv({
        WARP_TO_SLOT: decEpoch(2.5).absoluteSlot,
        SP_OVERRIDE: true,
      });

      const {
        value: { err, logs },
      } = await simMergeStake(rpc, await mergeStakeAccsFixtures());

      expect(err).toBeNull();
      expect(logs).toMatchInlineSnapshot(`
      [
        "Program Stake11111111111111111111111111111111111111 invoke [1]",
        "Program log: Instruction: Merge",
        "Program log: Checking if destination stake is mergeable",
        "Program log: Checking if source stake is mergeable",
        "Program log: Merging stake accounts",
        "Program Stake11111111111111111111111111111111111111 consumed 16554 of 200000 compute units",
        "Program Stake11111111111111111111111111111111111111 success",
      ]
      `);
    },
    TEST_TIMEOUT
  );
});
