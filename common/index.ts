import { $ } from "bun";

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
>(vars: SvcVars, svcToPorts: R): Promise<Svc<ResolveSvcToPortsToUrl<A, R>>> {
  await composeUp(vars);
  const { projName, dockerComposePath } = vars;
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
  await sh(`docker compose -p ${projName} -f ${dockerComposePath} down -v`);
}

async function composeUp({
  projName,
  dockerComposePath,
}: SvcVars): Promise<void> {
  await sh(
    `docker compose -p ${projName} -f ${dockerComposePath} up -d --wait`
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
  const r = await $`${{ raw: cmd }}`;
  if (r.exitCode !== 0) {
    throw new Error(`exit ${r.exitCode}.\n${r.text()}`);
  }
  return r;
}
