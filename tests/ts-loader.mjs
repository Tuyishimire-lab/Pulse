import { statSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';

const REPO_ROOT_URL = new URL('../', import.meta.url);
const KNOWN_EXT_RE = /\.(?:ts|tsx|mts|cts|js|mjs|cjs|json)$/;

function isExistingFile(filePath) {
  try {
    return statSync(filePath).isFile();
  } catch {
    return false;
  }
}

function resolveExtensionlessUrl(baseUrl) {
  const basePath = fileURLToPath(baseUrl);
  const candidates = [
    `${basePath}.ts`,
    `${basePath}.tsx`,
    `${basePath}/index.ts`,
    `${basePath}/index.tsx`,
  ];

  for (const candidate of candidates) {
    if (isExistingFile(candidate)) {
      return pathToFileURL(candidate).href;
    }
  }
  return null;
}

export async function resolve(specifier, context, nextResolve) {
  if (specifier === 'next/cache') {
    return nextResolve('next/cache.js', context);
  }

  if (specifier.startsWith('@/')) {
    const aliasBase = new URL(`./src/${specifier.slice(2)}`, REPO_ROOT_URL);
    if (KNOWN_EXT_RE.test(specifier)) {
      return { url: aliasBase.href, shortCircuit: true };
    }
    const resolved = resolveExtensionlessUrl(aliasBase);
    if (resolved) {
      return { url: resolved, shortCircuit: true };
    }
    return nextResolve(aliasBase.href, context);
  }

  if (
    (specifier.startsWith('./') || specifier.startsWith('../')) &&
    context.parentURL &&
    !KNOWN_EXT_RE.test(specifier)
  ) {
    const relBase = new URL(specifier, context.parentURL);
    const resolved = resolveExtensionlessUrl(relBase);
    if (resolved) {
      return { url: resolved, shortCircuit: true };
    }
  }

  return nextResolve(specifier, context);
}

