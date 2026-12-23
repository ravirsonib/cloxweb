import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Link, useParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Clock,
  Mail,
  MapPin,
  MessageSquare,
  Plus,
  RefreshCw,
  Search,
  ShieldAlert,
  TrendingUp,
  Users,
  XCircle,
} from 'lucide-react';
import { EmptyBlock, LoadingBlock } from '@/components/status-blocks';
import {
  Button,
  DataTable,
  Kpi,
  KpiStrip,
  Notice,
  PhoneLink,
  StatusPill,
  TextArea,
  useTableSort,
  type StatusPillTone,
} from '@/components/ui';
import { formatEnumLabel } from '@/lib/status-tone';
import {
  addBdeCoachingNote,
  getBdeTeamMember,
  getErrorDetail,
  listBdeTeam,
} from '@/lib/api';
import { formatCurrency } from '@/lib/currency';
import { cn } from '@/lib/cn';

function slaTone(status: 'GOOD' | 'WARNING' | 'BREACHED'): StatusPillTone {
  switch (status) {
    case 'GOOD':
      return 'ok';
    case 'WARNING':
      return 'warn';
    case 'BREACHED':
      return 'danger';
  }
}

function slaIcon(status: 'GOOD' | 'WARNING' | 'BREACHED') {
  switch (status) {
    case 'GOOD':
      return <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 inline mr-1" />;
    case 'WARNING':
      return <AlertTriangle className="h-3.5 w-3.5 text-amber-600 inline mr-1" />;
    case 'BREACHED':
      return <XCircle className="h-3.5 w-3.5 text-rose-600 inline mr-1" />;
  }
}

/**
 * OPS-STA-TEAM-01: State Master Local BDE Team View
 * Oversight of all Local BDEs in the state master's region, their territories, SLAs, open tasks, pipeline & earnings.
 */
export function OpsTeamPage() {
  const { t } = useTranslation();
  const [search, setSearch] = useState('');
  const [slaFilter, setSlaFilter] = useState<'ALL' | 'GOOD' | 'WARNING' | 'BREACHED'>('ALL');

  const query = useQuery({
    queryKey: ['ops', 'team'],
    queryFn: () => listBdeTeam(),
  });

  const data = query.data;
  const members = data?.members ?? [];

  const filteredMembers = useMemo(() => {
    return members.filter((m) => {
      if (slaFilter !== 'ALL' && m.slaStatus !== slaFilter) {
        return false;
      }
      if (search.trim()) {
        const q = search.toLowerCase();
        const matchName = m.name?.toLowerCase().includes(q) ?? false;
        const matchEmail = m.email.toLowerCase().includes(q);
        const matchTerritory = (m.territoryCode || m.territoryName || '').toLowerCase().includes(q);
        if (!matchName && !matchEmail && !matchTerritory) {
          return false;
        }
      }
      return true;
    });
  }, [members, search, slaFilter]);

  const rosterSort = useTableSort(filteredMembers, {
    name: (m) => m.name || m.email,
    territory: (m) => m.territoryCode || 'UNASSIGNED',
    status: (m) => m.status,
    sla: (m) => m.slaStatus,
    tasks: (m) => m.openTasksCount,
    pipeline: (m) => m.pipelineCount,
    accrual: (m) => m.accruedRevenueCents,
  });

  const totalPipeline = members.reduce((sum, m) => sum + m.pipelineCount, 0);
  const totalOverdue = members.reduce((sum, m) => sum + m.overdueTasksCount, 0);
  const totalRevenue = members.reduce((sum, m) => sum + m.accruedRevenueCents, 0);

  if (query.isLoading) {
    return (
      <LoadingBlock
        label={t('opsTeam.loadingTeam', { defaultValue: 'Loading Local BDE field team...' })}
      />
    );
  }

  if (query.isError) {
    return (
      <div className="space-y-4">
        <Notice tone="error">
          {t('opsTeam.failedLoadTeam', {
            defaultValue: 'Failed to load team roster: {{detail}}',
            detail: getErrorDetail(query.error),
          })}
        </Notice>
        <Button variant="secondary" onClick={() => query.refetch()}>
          {t('opsTeam.retry', { defaultValue: 'Retry' })}
        </Button>
      </div>
    );
  }

  const slaFilterLabels: Record<'ALL' | 'GOOD' | 'WARNING' | 'BREACHED', string> = {
    ALL: t('opsTeam.slaFilterAll', { defaultValue: 'All' }),
    GOOD: t('opsTeam.slaFilterGood', { defaultValue: 'Good' }),
    WARNING: t('opsTeam.slaFilterWarning', { defaultValue: 'Warning' }),
    BREACHED: t('opsTeam.slaFilterBreached', { defaultValue: 'Breached' }),
  };

  return (
    <div className="space-y-6">
      {/* Scope Banner */}
      <div className="clox-card bg-gradient-to-r from-orange-50 via-white to-orange-50/30 p-6 border-orange-200/80">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-orange-100 px-3 py-1 text-xs font-bold uppercase tracking-wider text-clox-orange">
                <MapPin className="h-3.5 w-3.5" />
                {t('opsTeam.regionBadge', {
                  defaultValue: '{{regionCode}} • Local BDE Field Team',
                  regionCode: data?.regionCode || '',
                })}
              </span>
            </div>
            <h1 className="mt-2 font-display text-2xl font-bold text-clox-ink sm:text-3xl">
              {t('opsTeam.pageTitle', {
                defaultValue: '{{regionName}} BDE Field Operations',
                regionName: data?.regionName || '',
              })}
            </h1>
            <p className="mt-1 text-sm text-clox-mute">
              {t('opsTeam.pageSubtitle', {
                defaultValue:
                  'State Master performance oversight: track Local BDE territory coverage, dispute triage SLAs, merchant acquisition pipelines, and 5% commission earnings.',
              })}
            </p>
          </div>
          <div className="flex items-center gap-3">
            <Button
              variant="secondary"
              className="text-xs"
              onClick={() => query.refetch()}
              disabled={query.isFetching}
            >
              <RefreshCw className={cn('h-3.5 w-3.5 mr-1.5', query.isFetching && 'animate-spin')} />
              {t('opsTeam.refresh', { defaultValue: 'Refresh' })}
            </Button>
          </div>
        </div>
      </div>

      {/* KPI Strip */}
      <KpiStrip>
        <Kpi
          label={t('opsTeam.kpiFieldBdesLabel', { defaultValue: 'Field BDEs' })}
          value={members.length}
          delta={t('opsTeam.kpiFieldBdesDelta', { defaultValue: 'Assigned territory operators' })}
        />
        <Kpi
          label={t('opsTeam.kpiAcquisitionPipeLabel', { defaultValue: 'State Acquisition Pipe' })}
          value={totalPipeline}
          delta={t('opsTeam.kpiAcquisitionPipeDelta', {
            defaultValue: 'Active merchant & carrier leads',
          })}
        />
        <Kpi
          label={t('opsTeam.kpiOverdueSlasLabel', { defaultValue: 'Overdue Triage SLAs' })}
          value={totalOverdue}
          urgent={totalOverdue > 0}
          delta={t('opsTeam.kpiOverdueSlasDelta', {
            defaultValue: 'Disputes > 24h triage breach',
          })}
        />
        <Kpi
          label={t('opsTeam.kpiTerritorySharePoolLabel', { defaultValue: 'Territory Share Pool' })}
          value={formatCurrency(totalRevenue)}
          delta={t('opsTeam.kpiTerritorySharePoolDelta', {
            defaultValue: '5% BDE commission accrual',
          })}
        />
      </KpiStrip>

      {/* Filters & Search */}
      <div className="clox-card p-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="relative flex-1 max-w-md">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-clox-mute" />
            <input
              type="text"
              placeholder={t('opsTeam.searchPlaceholder', {
                defaultValue: 'Search by BDE name, email, or territory...',
              })}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full rounded-lg border border-clox-border bg-clox-surface pl-9 pr-3 py-2 text-sm text-clox-ink focus:border-clox-orange focus:outline-none"
            />
          </div>

          <div className="flex items-center gap-2">
            <span className="text-xs font-semibold text-clox-mute uppercase tracking-wide">
              {t('opsTeam.slaHealthLabel', { defaultValue: 'SLA Health:' })}
            </span>
            {(['ALL', 'GOOD', 'WARNING', 'BREACHED'] as const).map((filter) => (
              <button
                key={filter}
                onClick={() => setSlaFilter(filter)}
                className={cn(
                  'rounded-lg px-2.5 py-1 text-xs font-medium transition-colors',
                  slaFilter === filter
                    ? 'bg-clox-orange text-white'
                    : 'bg-clox-surface-alt text-clox-mute hover:text-clox-ink',
                )}
              >
                {slaFilterLabels[filter]}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Team Roster Table */}
      <div className="clox-card p-5">
        <div className="flex items-center justify-between border-b border-clox-border pb-4">
          <div className="flex items-center gap-2">
            <Users className="h-5 w-5 text-clox-orange" />
            <h2 className="font-display text-lg font-bold text-clox-ink">
              {t('opsTeam.rosterTitle', {
                defaultValue: 'Territory Franchisee Roster ({{count}})',
                count: filteredMembers.length,
              })}
            </h2>
          </div>
        </div>

        {rosterSort.sortedRows.length > 0 ? (
          <div className="mt-4">
            <DataTable
              minWidthClassName="min-w-[54rem]"
              headers={[
                t('opsTeam.colBdeNameContact', { defaultValue: 'BDE Name & Contact' }),
                t('opsTeam.colTerritory', { defaultValue: 'Territory' }),
                t('opsTeam.colStatus', { defaultValue: 'Status' }),
                t('opsTeam.colSlaStatus', { defaultValue: 'SLA Status' }),
                t('opsTeam.colOpenOverdueTasks', { defaultValue: 'Open / Overdue Tasks' }),
                t('opsTeam.colPipeline', { defaultValue: 'Pipeline' }),
                t('opsTeam.colAccrual', { defaultValue: '5% Accrual' }),
                t('opsTeam.colAction', { defaultValue: 'Action' }),
              ]}
              headerClassNames={[
                undefined,
                undefined,
                undefined,
                undefined,
                undefined,
                undefined,
                'text-right',
                'text-right',
              ]}
              sortKeys={['name', 'territory', 'status', 'sla', 'tasks', 'pipeline', 'accrual', null]}
              sort={rosterSort}
            >
              {rosterSort.sortedRows.map((member) => (
                <tr key={member.id} className="border-t border-clox-border-soft hover:bg-clox-surface-alt/40 transition-colors">
                  <td className="px-4 py-3.5">
                    <p className="font-semibold text-clox-ink">
                      {member.name || t('opsTeam.unnamedBde', { defaultValue: 'Unnamed BDE' })}
                    </p>
                    <p className="text-xs text-clox-mute">{member.email}</p>
                    {member.phone ? (
                      <div className="mt-0.5">
                        <PhoneLink phone={member.phone} showIcon={false} className="text-xs text-clox-mute" />
                      </div>
                    ) : null}
                  </td>
                  <td className="px-4 py-3.5">
                    <span className="font-mono text-xs font-bold text-clox-ink bg-clox-surface-alt px-2 py-0.5 rounded">
                      {member.territoryCode ||
                        t('opsTeam.unassignedCode', { defaultValue: 'UNASSIGNED' })}
                    </span>
                    {member.territoryName ? (
                      <p className="text-xs text-clox-mute mt-0.5">{member.territoryName}</p>
                    ) : null}
                  </td>
                  <td className="px-4 py-3.5">
                    <StatusPill tone={member.active ? 'ok' : 'warn'}>
                      {formatEnumLabel(member.status)}
                    </StatusPill>
                  </td>
                  <td className="px-4 py-3.5">
                    <StatusPill tone={slaTone(member.slaStatus)}>
                      {slaIcon(member.slaStatus)}
                      {formatEnumLabel(member.slaStatus)}
                    </StatusPill>
                  </td>
                  <td className="px-4 py-3.5">
                    <p className="font-medium text-clox-ink">
                      {t('opsTeam.openTasksCount', {
                        defaultValue: '{{count}} open',
                        count: member.openTasksCount,
                      })}
                      {member.overdueTasksCount > 0 ? (
                        <span className="ml-1 text-rose-600 font-bold">
                          {t('opsTeam.overdueTasksCount', {
                            defaultValue: '({{count}} overdue)',
                            count: member.overdueTasksCount,
                          })}
                        </span>
                      ) : null}
                    </p>
                  </td>
                  <td className="px-4 py-3.5">
                    <span className="inline-flex items-center gap-1 font-semibold text-clox-ink">
                      <TrendingUp className="h-3.5 w-3.5 text-emerald-600" />
                      {t('opsTeam.pipelineLeadsCount', {
                        defaultValue: '{{count}} leads',
                        count: member.pipelineCount,
                      })}
                    </span>
                  </td>
                  <td className="px-4 py-3.5 text-right font-mono tabular-nums font-medium text-clox-ink">
                    {formatCurrency(member.accruedRevenueCents)}
                  </td>
                  <td className="px-4 py-3.5 text-right">
                    <Link to={`/ops/team/${member.id}`}>
                      <Button variant="secondary" className="text-xs">
                        {t('opsTeam.inspectAction', { defaultValue: 'Inspect' })} &rarr;
                      </Button>
                    </Link>
                  </td>
                </tr>
              ))}
            </DataTable>
          </div>
        ) : (
          <EmptyBlock
            title={t('opsTeam.emptyRosterTitle', { defaultValue: 'No Local BDEs match criteria' })}
            description={t('opsTeam.emptyRosterDescription', {
              defaultValue: 'Adjust your search query or SLA filter to view team members.',
            })}
          />
        )}
      </div>
    </div>
  );
}

/**
 * OPS-STA-TEAM-02: State Master Local BDE Detail & Coaching Page
 * In-depth performance inspection, triage disputes queue, assigned pipeline, and coaching notes log.
 */
export function OpsTeamDetailPage() {
  const { t } = useTranslation();
  const { id } = useParams<{ id: string }>();
  const queryClient = useQueryClient();
  const [activeTab, setActiveTab] = useState<'DISPUTES' | 'PIPELINE' | 'COACHING'>('DISPUTES');
  const [noteText, setNoteText] = useState('');

  const query = useQuery({
    queryKey: ['ops', 'team', id],
    queryFn: () => (id ? getBdeTeamMember(id) : null),
    enabled: Boolean(id),
  });

  const addNoteMutation = useMutation({
    mutationFn: (text: string) => (id ? addBdeCoachingNote(id, text) : Promise.reject('No ID')),
    onSuccess: () => {
      setNoteText('');
      queryClient.invalidateQueries({ queryKey: ['ops', 'team', id] });
    },
  });

  const member = query.data;
  const prospectRows = useMemo(() => member?.prospects ?? [], [member?.prospects]);
  const prospectsSort = useTableSort(prospectRows, {
    company: (p) => p.legalName,
    type: (p) => p.companyType,
    stage: (p) => p.stage,
    contact: (p) => p.contactName || p.email || '',
    date: (p) => new Date(p.createdAt).getTime(),
  });

  if (query.isLoading) {
    return (
      <LoadingBlock
        label={t('opsTeam.loadingBdeDetail', {
          defaultValue: 'Loading BDE telemetry and queue...',
        })}
      />
    );
  }

  if (query.isError || !member) {
    return (
      <div className="space-y-4">
        <Notice tone="error">
          {t('opsTeam.failedLoadBdeDetail', {
            defaultValue: 'Failed to load BDE details: {{detail}}',
            detail: getErrorDetail(query.error),
          })}
        </Notice>
        <Link to="/ops/team">
          <Button variant="secondary">
            <ArrowLeft className="h-4 w-4 mr-1.5" />{' '}
            {t('opsTeam.backToTeamRoster', { defaultValue: 'Back to Team Roster' })}
          </Button>
        </Link>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Back button */}
      <div>
        <Link
          to="/ops/team"
          className="inline-flex items-center text-sm font-semibold text-clox-mute hover:text-clox-ink"
        >
          <ArrowLeft className="h-4 w-4 mr-1" />{' '}
          {t('opsTeam.backToTeamRoster', { defaultValue: 'Back to Team Roster' })}
        </Link>
      </div>

      {/* Header Profile Card */}
      <div className="clox-card p-6 bg-gradient-to-r from-orange-50/60 via-white to-blue-50/40 border-clox-border">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-blue-100 px-3 py-1 text-xs font-bold uppercase tracking-wider text-blue-800">
                <MapPin className="h-3.5 w-3.5" />
                {member.regionCode} &bull; {member.territoryCode || 'FIELD'}
              </span>
              <StatusPill tone={slaTone(member.slaStatus)}>
                {slaIcon(member.slaStatus)}
                {t('opsTeam.slaPill', {
                  defaultValue: 'SLA: {{status}}',
                  status: formatEnumLabel(member.slaStatus),
                })}
              </StatusPill>
              <StatusPill tone={member.active ? 'ok' : 'warn'}>
                {formatEnumLabel(member.status)}
              </StatusPill>
            </div>
            <h1 className="mt-3 font-display text-2xl font-bold text-clox-ink sm:text-3xl">
              {member.name || t('opsTeam.unnamedBde', { defaultValue: 'Unnamed BDE' })}
            </h1>
            <p className="mt-1 text-sm text-clox-mute">
              {t('opsTeam.territoryOperatorLabel', { defaultValue: 'Territory Operator:' })}{' '}
              <span className="font-semibold text-clox-ink">{member.territoryName || member.territoryCode}</span>
              {member.companyName ? ` • ${member.companyName}` : ''}
            </p>
            <div className="mt-3 flex flex-wrap items-center gap-4 text-xs text-clox-mute">
              <span className="inline-flex items-center gap-1">
                <Mail className="h-3.5 w-3.5" /> {member.email}
              </span>
              {member.phone ? (
                <PhoneLink phone={member.phone} className="text-xs text-clox-mute" />
              ) : null}
              <span className="inline-flex items-center gap-1">
                <Clock className="h-3.5 w-3.5" />{' '}
                {t('opsTeam.joinedDate', {
                  defaultValue: 'Joined {{date}}',
                  date: new Date(member.createdAt).toLocaleDateString('en-AU', {
                    day: 'numeric',
                    month: 'short',
                    year: 'numeric',
                  }),
                })}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <Button
              variant="secondary"
              className="text-xs"
              onClick={() => query.refetch()}
              disabled={query.isFetching}
            >
              <RefreshCw className={cn('h-3.5 w-3.5 mr-1.5', query.isFetching && 'animate-spin')} />
              {t('opsTeam.refresh', { defaultValue: 'Refresh' })}
            </Button>
          </div>
        </div>
      </div>

      {/* KPI Strip */}
      <KpiStrip>
        <Kpi
          label={t('opsTeam.detailKpiOpenTasksLabel', { defaultValue: 'Open Tasks' })}
          value={member.openTasksCount}
          delta={t('opsTeam.detailKpiOpenTasksDelta', {
            defaultValue: 'Dispute triage & initial leads',
          })}
        />
        <Kpi
          label={t('opsTeam.detailKpiOverdueTriageLabel', { defaultValue: 'Overdue Triage' })}
          value={member.overdueTasksCount}
          urgent={member.overdueTasksCount > 0}
          delta={t('opsTeam.detailKpiOverdueTriageDelta', {
            defaultValue: 'Disputes > 24h unresolved',
          })}
        />
        <Kpi
          label={t('opsTeam.detailKpiPipelineProspectsLabel', {
            defaultValue: 'Pipeline Prospects',
          })}
          value={member.prospects.length}
          delta={t('opsTeam.detailKpiPipelineProspectsDelta', {
            defaultValue: 'Territory acquisition leads',
          })}
        />
        <Kpi
          label={t('opsTeam.detailKpiAccruedEarningsLabel', {
            defaultValue: '5% Accrued Earnings',
          })}
          value={formatCurrency(member.accruedRevenueCents)}
          delta={t('opsTeam.detailKpiAccruedEarningsDelta', {
            defaultValue: 'Gross platform commission',
          })}
        />
      </KpiStrip>

      {/* Navigation Tabs */}
      <div className="flex border-b border-clox-border">
        <button
          onClick={() => setActiveTab('DISPUTES')}
          className={cn(
            'flex items-center gap-2 border-b-2 px-5 py-3 text-sm font-semibold transition-colors',
            activeTab === 'DISPUTES'
              ? 'border-clox-orange text-clox-orange'
              : 'border-transparent text-clox-mute hover:text-clox-ink',
          )}
        >
          <ShieldAlert className="h-4 w-4" />
          {t('opsTeam.tabDisputeTriageQueue', {
            defaultValue: 'Dispute Triage Queue ({{count}})',
            count: member.recentDisputes.length,
          })}
        </button>

        <button
          onClick={() => setActiveTab('PIPELINE')}
          className={cn(
            'flex items-center gap-2 border-b-2 px-5 py-3 text-sm font-semibold transition-colors',
            activeTab === 'PIPELINE'
              ? 'border-clox-orange text-clox-orange'
              : 'border-transparent text-clox-mute hover:text-clox-ink',
          )}
        >
          <TrendingUp className="h-4 w-4" />
          {t('opsTeam.tabPipelineProspects', {
            defaultValue: 'Pipeline & Prospects ({{count}})',
            count: member.prospects.length,
          })}
        </button>

        <button
          onClick={() => setActiveTab('COACHING')}
          className={cn(
            'flex items-center gap-2 border-b-2 px-5 py-3 text-sm font-semibold transition-colors',
            activeTab === 'COACHING'
              ? 'border-clox-orange text-clox-orange'
              : 'border-transparent text-clox-mute hover:text-clox-ink',
          )}
        >
          <MessageSquare className="h-4 w-4" />
          {t('opsTeam.tabCoachingNotes', {
            defaultValue: 'Coaching Notes ({{count}})',
            count: member.coachingNotes.length,
          })}
        </button>
      </div>

      {/* Tab 1: Dispute Triage Queue */}
      {activeTab === 'DISPUTES' ? (
        <div className="clox-card p-5">
          <div className="flex items-center justify-between border-b border-clox-border pb-3">
            <h2 className="font-display text-lg font-bold text-clox-ink">
              {t('opsTeam.disputesSectionTitle', {
                defaultValue: 'Territory Disputes & First-Line Triage',
              })}
            </h2>
            <Link
              to="/ops/disputes"
              className="text-xs font-semibold text-clox-orange hover:underline"
            >
              {t('opsTeam.openDisputesSystem', { defaultValue: 'Open Disputes System' })} &rarr;
            </Link>
          </div>

          {member.recentDisputes.length > 0 ? (
            <div className="mt-4 divide-y divide-clox-border">
              {member.recentDisputes.map((d) => (
                <div
                  key={d.id}
                  className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 py-3.5 hover:bg-clox-surface-alt/40 rounded-lg px-2 transition-colors"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-sm font-bold text-clox-ink">
                        {d.disputeNumber}
                      </span>
                      <StatusPill tone={d.isOverdue ? 'danger' : 'warn'}>
                        {formatEnumLabel(d.status)}
                      </StatusPill>
                      {d.isOverdue ? (
                        <span className="inline-flex items-center gap-1 text-xs font-bold text-rose-600 bg-rose-50 px-2 py-0.5 rounded">
                          <AlertTriangle className="h-3 w-3" />{' '}
                          {t('opsTeam.slaBreachBadge', { defaultValue: 'SLA BREACH (>24h)' })}
                        </span>
                      ) : null}
                    </div>
                    <p className="mt-1 text-sm text-clox-ink font-medium">
                      {d.reason} &bull; <span className="text-xs text-clox-mute">{formatEnumLabel(d.type)}</span>
                    </p>
                    <p className="text-xs text-clox-mute">
                      {t('opsTeam.disputeAmountAndCreated', {
                        defaultValue: 'Amount: {{amount}} • Created {{date}}',
                        amount: d.disputedAmountCents
                          ? formatCurrency(d.disputedAmountCents)
                          : t('opsTeam.notAvailable', { defaultValue: 'N/A' }),
                        date: new Date(d.createdAt).toLocaleString(),
                      })}
                    </p>
                  </div>
                  <Link to={`/ops/disputes/${d.id}`}>
                    <Button variant="secondary" className="text-xs whitespace-nowrap">
                      {t('opsTeam.inspectDispute', { defaultValue: 'Inspect Dispute' })} &rarr;
                    </Button>
                  </Link>
                </div>
              ))}
            </div>
          ) : (
            <EmptyBlock
              title={t('opsTeam.emptyDisputesTitle', { defaultValue: 'No territory disputes' })}
              description={t('opsTeam.emptyDisputesDescription', {
                defaultValue:
                  "This Local BDE's territory has zero disputes currently pending triage or review.",
              })}
            />
          )}
        </div>
      ) : null}

      {/* Tab 2: Pipeline & Prospects */}
      {activeTab === 'PIPELINE' ? (
        <div className="clox-card p-5">
          <div className="flex items-center justify-between border-b border-clox-border pb-3">
            <h2 className="font-display text-lg font-bold text-clox-ink">
              {t('opsTeam.acquisitionPipelineTitle', { defaultValue: 'Acquisition Pipeline' })}
            </h2>
            <Link
              to="/ops/growth"
              className="text-xs font-semibold text-clox-orange hover:underline"
            >
              {t('opsTeam.openGrowthModule', { defaultValue: 'Open Growth Module' })} &rarr;
            </Link>
          </div>

          {prospectsSort.sortedRows.length > 0 ? (
            <div className="mt-4">
              <DataTable
                minWidthClassName="min-w-[38rem]"
                headers={[
                  t('opsTeam.colCompanyName', { defaultValue: 'Company Name' }),
                  t('opsTeam.colType', { defaultValue: 'Type' }),
                  t('opsTeam.colStage', { defaultValue: 'Stage' }),
                  t('opsTeam.colContact', { defaultValue: 'Contact' }),
                  t('opsTeam.colDateAdded', { defaultValue: 'Date Added' }),
                ]}
                sortKeys={['company', 'type', 'stage', 'contact', 'date']}
                sort={prospectsSort}
              >
                {prospectsSort.sortedRows.map((p) => (
                  <tr key={p.id} className="border-t border-clox-border-soft hover:bg-clox-surface-alt/40 transition-colors">
                    <td className="px-4 py-3 font-semibold text-clox-ink">{p.legalName}</td>
                    <td className="px-4 py-3 text-xs font-bold uppercase tracking-wider text-clox-mute">
                      {p.companyType}
                    </td>
                    <td className="px-4 py-3">
                      <StatusPill tone="info">{formatEnumLabel(p.stage)}</StatusPill>
                    </td>
                    <td className="px-4 py-3 text-xs text-clox-mute">
                      {p.contactName || '-'}
                      {p.email ? ` · ${p.email}` : ''}
                    </td>
                    <td className="px-4 py-3 text-xs text-clox-mute">
                      {new Date(p.createdAt).toLocaleDateString('en-AU', {
                        day: 'numeric',
                        month: 'short',
                        year: 'numeric',
                      })}
                    </td>
                  </tr>
                ))}
              </DataTable>
            </div>
          ) : (
            <EmptyBlock
              title={t('opsTeam.emptyProspectsTitle', { defaultValue: 'No prospects recorded' })}
              description={t('opsTeam.emptyProspectsDescription', {
                defaultValue:
                  'This Local BDE has not yet added any commercial accounts to their territory pipeline.',
              })}
            />
          )}
        </div>
      ) : null}

      {/* Tab 3: Coaching Notes */}
      {activeTab === 'COACHING' ? (
        <div className="space-y-6">
          {/* Add Note Form */}
          <div className="clox-card p-5">
            <h2 className="font-display text-base font-bold text-clox-ink">
              {t('opsTeam.logCoachingNoteTitle', {
                defaultValue: 'Log State Master Coaching / SLA Note',
              })}
            </h2>
            <p className="mt-1 text-xs text-clox-mute">
              {t('opsTeam.logCoachingNoteDescription', {
                defaultValue:
                  'Document 1-on-1 operational coaching sessions, territory realignment instructions, or SLA breach remediation plans.',
              })}
            </p>
            <div className="mt-4 space-y-3">
              <TextArea
                rows={3}
                placeholder={t('opsTeam.coachingNotePlaceholder', {
                  defaultValue: 'Enter coaching notes, SLA warnings, or territory action items...',
                })}
                value={noteText}
                onChange={(e) => setNoteText(e.target.value)}
              />
              <div className="flex justify-end">
                <Button
                  variant="cta"
                  className="text-xs"
                  onClick={() => addNoteMutation.mutate(noteText)}
                  disabled={noteText.trim().length < 3 || addNoteMutation.isPending}
                >
                  <Plus className="h-3.5 w-3.5 mr-1" />
                  {addNoteMutation.isPending
                    ? t('opsTeam.loggingNote', { defaultValue: 'Logging Note...' })
                    : t('opsTeam.saveCoachingNote', { defaultValue: 'Save Coaching Note' })}
                </Button>
              </div>
            </div>
          </div>

          {/* Coaching Notes History */}
          <div className="clox-card p-5">
            <h2 className="font-display text-base font-bold text-clox-ink border-b border-clox-border pb-3">
              {t('opsTeam.coachingHistoryTitle', {
                defaultValue: 'Coaching & Remediation History ({{count}})',
                count: member.coachingNotes.length,
              })}
            </h2>

            {member.coachingNotes.length > 0 ? (
              <div className="mt-4 space-y-4">
                {member.coachingNotes.map((note) => (
                  <div
                    key={note.id}
                    className="rounded-lg border border-clox-border bg-clox-surface-alt/40 p-4"
                  >
                    <div className="flex items-center justify-between text-xs text-clox-mute border-b border-clox-border/60 pb-2">
                      <span className="font-semibold text-clox-ink">
                        {t('opsTeam.loggedByAuthor', {
                          defaultValue: 'Logged by {{author}}',
                          author: note.authorName,
                        })}
                      </span>
                      <span>{new Date(note.createdAt).toLocaleString()}</span>
                    </div>
                    <p className="mt-3 text-sm text-clox-ink whitespace-pre-wrap">{note.text}</p>
                  </div>
                ))}
              </div>
            ) : (
              <EmptyBlock
                title={t('opsTeam.emptyCoachingTitle', {
                  defaultValue: 'No coaching notes recorded',
                })}
                description={t('opsTeam.emptyCoachingDescription', {
                  defaultValue:
                    'Use the form above to log performance feedback and coaching items for this BDE.',
                })}
              />
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}
