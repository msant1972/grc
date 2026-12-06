-- ============================================================================
-- Bootstrap do PostgreSQL para a plataforma vCISO (corre uma vez, como superutilizador):
--   sudo -u postgres psql -v owner_pw='...' -v app_pw='...' -v dbs='vciso_dev vciso_test' -f deploy/db/bootstrap.sql
-- Idempotente: pode voltar a ser executado (atualiza as palavras-passe).
-- ============================================================================
\set ON_ERROR_STOP on

-- vciso_owner: dono do esquema; corre as migrations. Não é superutilizador.
SELECT 'CREATE ROLE vciso_owner LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS'
WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'vciso_owner') \gexec
ALTER ROLE vciso_owner WITH LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS PASSWORD :'owner_pw';

-- vciso_app: role da aplicação. Sem BYPASSRLS e sem ser dono de tabelas (FORCE RLS aplica-se-lhe sempre).
SELECT 'CREATE ROLE vciso_app LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS'
WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'vciso_app') \gexec
ALTER ROLE vciso_app WITH LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS PASSWORD :'app_pw';

-- Bases de dados (lista separada por espaços na variável :dbs)
SELECT format('CREATE DATABASE %I OWNER vciso_owner ENCODING ''UTF8'' TEMPLATE template0', d)
FROM unnest(string_to_array(:'dbs', ' ')) AS d
WHERE NOT EXISTS (SELECT 1 FROM pg_database WHERE datname = d) \gexec

SELECT format('REVOKE ALL ON DATABASE %I FROM PUBLIC', d) FROM unnest(string_to_array(:'dbs', ' ')) AS d \gexec
SELECT format('GRANT CONNECT, TEMPORARY ON DATABASE %I TO vciso_app', d) FROM unnest(string_to_array(:'dbs', ' ')) AS d \gexec
SELECT format('GRANT ALL ON DATABASE %I TO vciso_owner', d) FROM unnest(string_to_array(:'dbs', ' ')) AS d \gexec
