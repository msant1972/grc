/**
 * PM2 — produção (secção 8.1). Corre como utilizador `vciso` (PM2_HOME=/var/lib/vciso/.pm2).
 *
 * - vciso-api: 2 instâncias em cluster, sem tarefas agendadas.
 * - vciso-worker: 1 instância em fork; único processo com pg-boss (agendamentos executam uma vez).
 *
 * Os segredos não ficam aqui nem no dump do PM2: cada processo lê /etc/vciso/vciso.env (0600, dono vciso)
 * com `node --env-file`. Os caminhos usam o symlink `current` da release ativa (deploy/deploy.sh).
 *
 * A porta é 3100 (e não 3000) porque nesta máquina a API de desenvolvimento já usa 127.0.0.1:3000.
 */
const ROOT = '/opt/vciso-platform/current';
const ENV_FILE = '/etc/vciso/vciso.env';

module.exports = {
  apps: [
    {
      name: 'vciso-api',
      cwd: `${ROOT}/apps/api`,
      script: `${ROOT}/apps/api/dist/main.js`,
      node_args: `--env-file=${ENV_FILE}`,
      instances: 2,
      exec_mode: 'cluster',
      max_memory_restart: '1G',
      kill_timeout: 10000,
      listen_timeout: 15000,
      env: {
        NODE_ENV: 'production',
        HOST: '127.0.0.1',
        PORT: '3100',
      },
      error_file: '/var/log/vciso/api-error.log',
      out_file: '/var/log/vciso/api-out.log',
      merge_logs: true,
      time: true,
    },
    {
      name: 'vciso-worker',
      cwd: `${ROOT}/apps/api`,
      script: `${ROOT}/apps/api/dist/worker.js`,
      node_args: `--env-file=${ENV_FILE}`,
      instances: 1,
      exec_mode: 'fork',
      max_memory_restart: '1G',
      kill_timeout: 30000,
      env: {
        NODE_ENV: 'production',
      },
      error_file: '/var/log/vciso/worker-error.log',
      out_file: '/var/log/vciso/worker-out.log',
      time: true,
    },
  ],
};
