import { test } from "vitest";
import {
  type AccountInfoBase,
  type SolanaRpcResponse,
  type Rpc,
  type SolanaRpcApi,
  createRpc,
  createJsonRpcApi,
  createDefaultRpcTransport,
} from "@solana/kit";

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

test("TODO", () => {});
