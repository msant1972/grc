import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { RequestContext } from '../../common/context/request-context';

export interface LogFilters {
  from?: string;
  to?: string;
  organizationId?: string;
  status?: 'OK' | 'ERROR';
  kind?: string;
  q?: string;
  page: number;
  pageSize: number;
}

const TZ = 'Europe/Lisbon';

/** Logs das chamadas ao LLM e resumo de custos (só PLATFORM_SUPER_ADMIN; a RLS de ai_call_logs também o exige). */
@Injectable()
export class AiLogsService {
  constructor(private readonly ctx: RequestContext) {}

  private rows<T>(res: unknown): T[] {
    return ((res as { rows?: T[] }).rows ?? (res as T[])) as T[];
  }

  async list(f: LogFilters) {
    const where = sql`TRUE
      ${f.from ? sql`AND created_at >= ${f.from}::timestamptz` : sql``}
      ${f.to ? sql`AND created_at < (${f.to}::date + 1)::timestamptz` : sql``}
      ${f.organizationId ? sql`AND organization_id = ${f.organizationId}::uuid` : sql``}
      ${f.status ? sql`AND status = ${f.status}` : sql``}
      ${f.kind ? sql`AND kind = ${f.kind}` : sql``}
      ${
        f.q
          ? sql`AND (organization_name ILIKE ${'%' + f.q + '%'} OR policy_code ILIKE ${'%' + f.q + '%'}
                 OR model_used ILIKE ${'%' + f.q + '%'} OR provider ILIKE ${'%' + f.q + '%'}
                 OR requested_by_email ILIKE ${'%' + f.q + '%'})`
          : sql``
      }`;
    const items = this.rows(
      await this.ctx.db.execute(sql`
      SELECT id, created_at AS "createdAt", kind, organization_id AS "organizationId", organization_name AS "organizationName",
             holding_name AS "holdingName", policy_code AS "policyCode", template_code AS "templateCode",
             requested_by_email AS "requestedByEmail", provider, model_requested AS "modelRequested",
             model_used AS "modelUsed", reasoning_enabled AS "reasoningEnabled", reasoning_effort AS "reasoningEffort",
             prompt_tokens AS "promptTokens", completion_tokens AS "completionTokens",
             reasoning_tokens AS "reasoningTokens", cost_usd::float8 AS "costUsd", latency_ms AS "latencyMs",
             status, http_status AS "httpStatus", error
        FROM ai_call_logs WHERE ${where}
       ORDER BY created_at DESC LIMIT ${f.pageSize} OFFSET ${(f.page - 1) * f.pageSize}`),
    );
    const [{ n }] = this.rows<{ n: number }>(
      await this.ctx.db.execute(sql`SELECT count(*)::int AS n FROM ai_call_logs WHERE ${where}`),
    ) as [{ n: number }];
    const companies = this.rows(
      await this.ctx.db.execute(sql`
      SELECT DISTINCT organization_id AS id, organization_name AS name FROM ai_call_logs
       WHERE organization_id IS NOT NULL ORDER BY organization_name`),
    );
    return { items, total: n, page: f.page, pageSize: f.pageSize, companies };
  }

  async detail(id: string) {
    const [row] = this.rows(
      await this.ctx.db.execute(sql`
      SELECT id, created_at AS "createdAt", ai_request_id AS "aiRequestId", kind, organization_name AS "organizationName",
             holding_name AS "holdingName", policy_code AS "policyCode", template_code AS "templateCode",
             requested_by_email AS "requestedByEmail", provider, model_requested AS "modelRequested",
             model_used AS "modelUsed", reasoning_enabled AS "reasoningEnabled", reasoning_effort AS "reasoningEffort",
             prompt_tokens AS "promptTokens", completion_tokens AS "completionTokens",
             reasoning_tokens AS "reasoningTokens", cost_usd::float8 AS "costUsd", latency_ms AS "latencyMs",
             status, http_status AS "httpStatus", error, finish_reason AS "finishReason",
             request_messages AS "requestMessages", response_text AS "responseText", reasoning_text AS "reasoningText"
        FROM ai_call_logs WHERE id = ${id}::uuid`),
    );
    if (!row) throw new NotFoundException('Registo não encontrado');
    return row;
  }

  /** `month` = YYYY-MM (mês dos gráficos); os totais referem-se sempre ao mês atual, ao anterior e ao ano. */
  async costs(month?: string) {
    if (month && !/^\d{4}-(0[1-9]|1[0-2])$/.test(month))
      throw new BadRequestException('Mês inválido (YYYY-MM)');
    const [totals] = this.rows<{
      currentMonth: number;
      previousMonth: number;
      yearToDate: number;
      currentRequests: number;
      previousRequests: number;
      yearRequests: number;
    }>(
      await this.ctx.db.execute(sql`
      WITH t AS (
        SELECT date_trunc('month', now() AT TIME ZONE ${TZ}) AS m0,
               date_trunc('year', now() AT TIME ZONE ${TZ}) AS y0
      )
      SELECT coalesce(sum(cost_usd) FILTER (WHERE l.created_at AT TIME ZONE ${TZ} >= t.m0), 0)::float8 AS "currentMonth",
             coalesce(sum(cost_usd) FILTER (WHERE l.created_at AT TIME ZONE ${TZ} >= t.m0 - interval '1 month'
                                              AND l.created_at AT TIME ZONE ${TZ} < t.m0), 0)::float8 AS "previousMonth",
             coalesce(sum(cost_usd) FILTER (WHERE l.created_at AT TIME ZONE ${TZ} >= t.y0), 0)::float8 AS "yearToDate",
             count(*) FILTER (WHERE l.created_at AT TIME ZONE ${TZ} >= t.m0)::int AS "currentRequests",
             count(*) FILTER (WHERE l.created_at AT TIME ZONE ${TZ} >= t.m0 - interval '1 month'
                                AND l.created_at AT TIME ZONE ${TZ} < t.m0)::int AS "previousRequests",
             count(*) FILTER (WHERE l.created_at AT TIME ZONE ${TZ} >= t.y0)::int AS "yearRequests"
        FROM ai_call_logs l, t
       WHERE l.created_at AT TIME ZONE ${TZ} >= LEAST(t.y0, t.m0 - interval '1 month')`),
    ) as [never];
    const sel = month
      ? sql`to_date(${month} || '-01', 'YYYY-MM-DD')`
      : sql`date_trunc('month', now() AT TIME ZONE ${TZ})::date`;
    const [{ monthStart }] = this.rows<{ monthStart: string }>(
      await this.ctx.db.execute(sql`SELECT to_char(${sel}, 'YYYY-MM') AS "monthStart"`),
    ) as [{ monthStart: string }];
    const byCompany = this.rows(
      await this.ctx.db.execute(sql`
      SELECT organization_id AS "organizationId",
             coalesce(organization_name, 'Plataforma (testes)') AS name,
             holding_name AS "holdingName",
             coalesce(sum(cost_usd), 0)::float8 AS "costUsd", count(*)::int AS requests
        FROM ai_call_logs
       WHERE date_trunc('month', created_at AT TIME ZONE ${TZ}) = ${sel}::timestamp
       GROUP BY organization_id, organization_name, holding_name
       ORDER BY sum(cost_usd) DESC NULLS LAST, count(*) DESC`),
    );
    const daily = this.rows(
      await this.ctx.db.execute(sql`
      SELECT to_char(d.day, 'YYYY-MM-DD') AS day, coalesce(x.requests, 0)::int AS requests,
             coalesce(x.cost, 0)::float8 AS "costUsd", coalesce(x.errors, 0)::int AS errors
        FROM generate_series(${sel}::timestamp, ${sel}::timestamp + interval '1 month' - interval '1 day', interval '1 day') AS d(day)
        LEFT JOIN (
          SELECT date_trunc('day', created_at AT TIME ZONE ${TZ}) AS day, count(*) AS requests, sum(cost_usd) AS cost,
                 count(*) FILTER (WHERE status = 'ERROR') AS errors
            FROM ai_call_logs
           WHERE date_trunc('month', created_at AT TIME ZONE ${TZ}) = ${sel}::timestamp
           GROUP BY 1) x ON x.day = d.day
       ORDER BY d.day`),
    );
    return { month: monthStart, totals, byCompany, daily };
  }
}
