import swc from 'unplugin-swc';
import { defineConfig } from 'vitest/config';
import { BaseSequencer, type TestSpecification } from 'vitest/node';

/** Ordem alfabética e estável: os ficheiros partilham a base e alguns dependem do estado inicial dos fixtures. */
class AlphabeticalSequencer extends BaseSequencer {
  override async sort(files: TestSpecification[]) {
    return [...files].sort((a, b) => a.moduleId.localeCompare(b.moduleId));
  }
}

export default defineConfig({
  // SWC emite os metadados de decorators necessários à injeção de dependências do NestJS.
  plugins: [swc.vite({ module: { type: 'es6' } })],
  test: {
    include: ['test/**/*.spec.ts'],
    globalSetup: ['test/support/global-setup.ts'],
    setupFiles: ['test/support/env.ts'],
    // Todos os testes partilham a base vciso_test.
    fileParallelism: false,
    sequence: { sequencer: AlphabeticalSequencer },
    testTimeout: 30_000,
    hookTimeout: 60_000,
  },
});
