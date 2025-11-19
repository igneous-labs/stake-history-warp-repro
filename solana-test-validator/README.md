# solana-test-validator

solana-test-validator repro. All code in `test/index.test.ts`

## Setup

```sh
docker pull sanctumso/solana-test-validator:3.1.1
```

so that the docker compose commands dont timeout waiting for download.

Docker image built from https://github.com/igneous-labs/solana-test-validator-docker/tree/v3

## Run

```sh
bun test
```

## Issue Description

Using the `--warp-slot` option of `solana-test-validator` does not update the `StakeHistory` sysvar properly, with it remaining as

```js
[
  {
    epoch: 0n,
    stakeHistory: {
      activating: 0n,
      deactivating: 0n,
      effective: 999999997717120n,
    },
  },
];
```

regardless of which epoch the validator warps to.

This causes any stake program instructions that involve calling `stake_history.get_entry` to [fail on this assertion](https://github.com/solana-program/stake/blob/5ce1f168ca5ccb6339f232d268d3ca0a723fcd2c/interface/src/sysvar/stake_history.rs#L112-L113).

The `warp epoch 2 failure` test demonstrates this by warping the validator to epoch 2 and calling `stake::Merge` on 2 stake accounts that have `activationEpoch=1`. Transaction simulation fails.

## Workaround

Since sysvars cant be easily overridden in `solana-test-validator`, the current hacky workaround is to replace the test validator' stake program with a [fork that has the assertion commented out](https://github.com/igneous-labs/stake/tree/disable-assert).

## Debugging

To easily test changes to `solana-test-validator` that might resolve this issue, you can replace `const rpc = await nextStv(...)` snippets in `test/index.test.ts` with a solana RPC that connects to your separately running `solana-test-validator`
