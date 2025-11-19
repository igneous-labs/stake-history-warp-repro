#!/bin/bash

# script meant to start solana-test-validator in docker container.
# 
# Env vars:
# - WARP_TO_SLOT (optional): slot to warp to 
# - SP_OVERRIDE (optional): if set override stake program with the fork with assertion commented out

STV_ARGS=(
    "--reset"
    "--quiet"
    "--account-dir"
    "/test-fixtures"
)

if [ -n "$WARP_TO_SLOT" ]; then
    STV_ARGS+=(
        "-w"
        $WARP_TO_SLOT
    )
fi

if [ -n "$SP_OVERRIDE" ]; then
    STV_ARGS+=(
        "--upgradeable-program"
        "Stake11111111111111111111111111111111111111"
        "/test-fixtures/programs/stake.so"
        "none"
    )
fi

solana-test-validator ${STV_ARGS[@]}
