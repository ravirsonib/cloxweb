import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo, useState, type MouseEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { EmptyBlock, LoadingBlock } from '@/components/status-blocks';
import {
  ActionGroup,
  Button,
  DataCardList,
  DataTable,
  EmailLink,
  Field,
  IconButton,
  Modal,
  Notice,
  PaginationBar,
  PhoneLink,
  ResponsiveDataView,
  Select,
  ViewModeToggle,
  dataCardClassName,
  useConfirm,
  useDataViewMode,
  useToast,
} from '@/components/ui';
import { Mail, Plus, Send, Trash2 } from 'lucide-react';
import {
  createAdminLead,
  deleteLead,
  exportLeadsCsv,
  getErrorDetail,
  listLeads,
  sendBulkLeadLaunchInvites,
  sendLeadLaunchInvite,
  updateLead,
} from '@/lib/api';
import {
  LEAD_STATUS_KEYS,
  LEAD_TYPE_KEYS,
  formatDateTime,
  formatLeadStatus,
  formatLeadType,
  type LeadListItem,
} from '@/lib/leads';
import { LeadStatus, LeadType } from '@/shared/types';

export function LeadsPage() {
  const { t } = useTranslation('common');
  const [searchParams, setSearchParams] = useSearchParams();
  const [exporting, setExporting] = useState(false);
  const qc = useQueryClient();
  const toast = useToast();
  const confirm = useConfirm();

  const page = Number(searchParams.get('page') || '1') || 1;
  const q = searchParams.get('q') || '';
  const type = (searchParams.get('type') || '') as LeadType | '';
  const status = (searchParams.get('status') || '') as LeadStatus | '';

  const [viewMode, setViewMode] = useDataViewMode('leads', 'list');
  const [searchDraft, setSearchDraft] = useState(q);
  const [testLeadOpen, setTestLeadOpen] = useState(false);
  const [bulkInviteOpen, setBulkInviteOpen] = useState(false);
  const [includeAlreadyInvited, setIncludeAlreadyInvited] = useState(false);
  const [newLeadForm, setNewLeadForm] = useState<{
    type: LeadType;
    email: string;
    companyName: string;
    phone: string;
    state: string;
    territory: string;
  }>({
    type: LeadType.REGISTRY_SENDER,
    email: '',
    companyName: '',
    phone: '',
    state: 'VIC',
    territory: '',
  });

  const query = useMemo(
    () => ({
      page,
      pageSize: 20,
      q: q || undefined,
      type: type || undefined,
      status: status || undefined,
    }),
    [page, q, type, status],
  );

  const leadsQuery = useQuery({
    queryKey: ['admin', 'leads', query],
    queryFn: ({ signal }) => listLeads(query, { signal }),
  });

  const statusMutation = useMutation({
    mutationFn: ({ id, nextStatus }: { id: string; nextStatus: LeadStatus }) =>
      updateLead(id, { status: nextStatus }),
    onSuccess: async () => {
      toast.success(t('admin.statusUpdated'));
      await qc.invalidateQueries({ queryKey: ['admin', 'leads'] });
      await qc.invalidateQueries({ queryKey: ['admin', 'dashboard'] });
    },
    onError: (err) => toast.error(getErrorDetail(err)),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => deleteLead(id),
    onSuccess: async () => {
      toast.success(t('admin.deleteLeadSuccess'));
      await qc.invalidateQueries({ queryKey: ['admin', 'leads'] });
      await qc.invalidateQueries({ queryKey: ['admin', 'dashboard'] });
    },
    onError: (err) => toast.error(getErrorDetail(err)),
  });

  const createLeadMutation = useMutation({
    mutationFn: () =>
      createAdminLead({
        type: newLeadForm.type,
        email: newLeadForm.email.trim(),
        companyName: newLeadForm.companyName.trim() || undefined,
        phone: newLeadForm.phone.trim() || undefined,
        state: newLeadForm.state || undefined,
        territory: newLeadForm.territory.trim() || undefined,
        source: 'admin-test-lead',
      }),
    onSuccess: async () => {
      toast.success(
        t('admin.testLeadCreated', { defaultValue: 'Test lead added to Leads.' }),
      );
      setTestLeadOpen(false);
      setNewLeadForm({
        type: LeadType.REGISTRY_SENDER,
        email: '',
        companyName: '',
        phone: '',
        state: 'VIC',
        territory: '',
      });
      await qc.invalidateQueries({ queryKey: ['admin', 'leads'] });
      await qc.invalidateQueries({ queryKey: ['admin', 'dashboard'] });
    },
    onError: (err) => toast.error(getErrorDetail(err)),
  });

  const singleInviteMutation = useMutation({
    mutationFn: (id: string) => sendLeadLaunchInvite(id),
    onSuccess: async (res) => {
      if (res.emailSkipped) {
        toast.warn(
          t('admin.inviteSmtpSkipped', {
            defaultValue:
              'Lead marked Invited, but SMTP is not configured — email was skipped.',
          }),
        );
      } else {
        toast.success(
          t('admin.inviteSentSingle', {
            defaultValue: 'Launch invite email sent to {{email}}.',
            email: res.email,
          }),
        );
      }
      await qc.invalidateQueries({ queryKey: ['admin', 'leads'] });
      await qc.invalidateQueries({ queryKey: ['admin', 'dashboard'] });
    },
    onError: (err) => toast.error(getErrorDetail(err)),
  });

  const bulkInviteMutation = useMutation({
    mutationFn: () =>
      sendBulkLeadLaunchInvites({
        type: type || undefined,
        status: status || undefined,
        q: q || undefined,
        includeAlreadyInvited,
      }),
    onSuccess: async (res) => {
      setBulkInviteOpen(false);
      if (res.sent === 0 && res.failed === 0) {
        toast.warn(
          t('admin.bulkInviteNoneEligible', {
            defaultValue: 'No eligible leads found ({{skipped}} skipped).',
            skipped: res.skipped,
          }),
        );
      } else if (res.emailSkippedCount > 0) {
        toast.warn(
          t('admin.bulkInviteSmtpSkipped', {
            defaultValue:
              'Processed {{sent}} lead(s) ({{skipped}} skipped), but SMTP is not configured so emails were skipped.',
            sent: res.sent,
            skipped: res.skipped,
          }),
        );
      } else if (res.failed > 0) {
        toast.warn(
          t('admin.bulkInvitePartial', {
            defaultValue: 'Sent {{sent}}, skipped {{skipped}}, failed {{failed}}.',
            sent: res.sent,
            skipped: res.skipped,
            failed: res.failed,
          }),
        );
      } else {
        toast.success(
          t('admin.bulkInviteSuccess', {
            defaultValue: 'Launch invite emails sent to {{sent}} lead(s) ({{skipped}} skipped).',
            sent: res.sent,
            skipped: res.skipped,
          }),
        );
      }
      await qc.invalidateQueries({ queryKey: ['admin', 'leads'] });
      await qc.invalidateQueries({ queryKey: ['admin', 'dashboard'] });
    },
    onError: (err) => toast.error(getErrorDetail(err)),
  });

  const items = leadsQuery.data?.items ?? [];
  const totalPages = leadsQuery.data?.totalPages ?? 1;
  const total = leadsQuery.data?.total ?? 0;
  const busy =
    statusMutation.isPending ||
    deleteMutation.isPending ||
    singleInviteMutation.isPending ||
    bulkInviteMutation.isPending;

  function updateFilter(key: string, value: string) {
    const next = new URLSearchParams(searchParams);
    if (value) next.set(key, value);
    else next.delete(key);
    if (key !== 'page') next.delete('page');
    setSearchParams(next);
  }

  function applySearch() {
    updateFilter('q', searchDraft.trim());
  }

  async function onExport() {
    setExporting(true);
    try {
      await exportLeadsCsv({
        q: q || undefined,
        type: type || undefined,
        status: status || undefined,
      });
    } finally {
      setExporting(false);
    }
  }

  async function onStatusChange(lead: LeadListItem, nextStatus: LeadStatus) {
    if (nextStatus === lead.status) return;
    const ok = await confirm({
      title: t('confirm.changeLeadStatusTitle'),
      description: t('confirm.changeLeadStatusBody', {
        from: formatLeadStatus(lead.status),
        to: formatLeadStatus(nextStatus),
      }),
      confirmLabel: t('admin.saveStatus'),
    });
    if (!ok) return;
    statusMutation.mutate({ id: lead.id, nextStatus });
  }

  async function onDelete(lead: LeadListItem) {
    const ok = await confirm({
      title: t('confirm.deleteLeadTitle'),
      description: t('confirm.deleteLeadBody'),
      confirmLabel: t('admin.deleteLead'),
      tone: 'destructive',
    });
    if (!ok) return;
    deleteMutation.mutate(lead.id);
  }

  async function onSendInvite(lead: LeadListItem) {
    const isResend = lead.status === LeadStatus.INVITED;
    const ok = await confirm({
      title: isResend
        ? t('admin.resendInviteTitle', { defaultValue: 'Resend launch invite email?' })
        : t('admin.sendInviteTitle', { defaultValue: 'Send launch invite email?' }),
      description: t('admin.sendInviteBody', {
        defaultValue:
          'Send the {{type}} launch invitation email to {{email}} and mark this lead as Invited.',
        type: formatLeadType(lead.type),
        email: lead.email,
      }),
      confirmLabel: isResend
        ? t('admin.resendInvite', { defaultValue: 'Resend invite' })
        : t('admin.sendInvite', { defaultValue: 'Send invite' }),
    });
    if (!ok) return;
    singleInviteMutation.mutate(lead.id);
  }

  function sendInviteButton(lead: LeadListItem) {
    const disabled =
      busy ||
      lead.status === LeadStatus.REJECTED ||
      lead.status === LeadStatus.DUPLICATE;
    const isResend = lead.status === LeadStatus.INVITED;
    const label = isResend
      ? t('admin.resendInvite', { defaultValue: 'Resend launch invite' })
      : t('admin.sendInvite', { defaultValue: 'Send launch invite' });
    return (
      <IconButton
        type="button"
        icon={Mail}
        label={label}
        tooltip={
          lead.status === LeadStatus.REJECTED || lead.status === LeadStatus.DUPLICATE
            ? t('admin.inviteDisabledStatus', {
                defaultValue: 'Cannot invite rejected or duplicate leads',
              })
            : label
        }
        variant="secondary"
        size="sm"
        disabled={disabled}
        onMouseDown={stopRowNav}
        onClick={(event) => {
          stopRowNav(event);
          void onSendInvite(lead);
        }}
      />
    );
  }

  function stopRowNav(event: MouseEvent) {
    event.preventDefault();
    event.stopPropagation();
  }

  function statusSelect(lead: LeadListItem) {
    return (
      <div
        className="min-w-0 w-full sm:min-w-[9.5rem] sm:w-auto"
        onMouseDown={stopRowNav}
        onClick={stopRowNav}
      >
        <Select
          className="mb-0"
          aria-label={t('admin.colStatus')}
          value={lead.status}
          disabled={busy}
          onChange={(event) => {
            void onStatusChange(lead, event.target.value as LeadStatus);
          }}
        >
          {LEAD_STATUS_KEYS.map((value) => (
            <option key={value} value={value}>
              {t(`leadStatuses.${value}`)}
            </option>
          ))}
        </Select>
      </div>
    );
  }

  function deleteButton(lead: LeadListItem) {
    return (
      <IconButton
        type="button"
        icon={Trash2}
        label={t('admin.deleteLead')}
        tooltip={t('admin.deleteLead')}
        variant="destructive"
        size="sm"
        disabled={busy}
        onMouseDown={stopRowNav}
        onClick={(event) => {
          stopRowNav(event);
          void onDelete(lead);
        }}
      />
    );
  }

  function renderLeadCard(lead: LeadListItem) {
    return (
      <div className={`${dataCardClassName} h-full flex flex-col justify-between`}>
        <div>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div className="min-w-0">
              <Link
                to={`/leads/${lead.id}`}
                className="truncate font-medium text-clox-ink hover:text-clox-orange block"
              >
                {lead.companyName || lead.email}
                {lead.priority ? (
                  <span className="ml-2 text-xs text-clox-orange">★</span>
                ) : null}
              </Link>
              <div className="mt-1 flex flex-col gap-0.5">
                <EmailLink email={lead.email} maxWidthClassName="max-w-[200px]" />
                {lead.phone ? <PhoneLink phone={lead.phone} /> : null}
              </div>
            </div>
            {statusSelect(lead)}
          </div>
        </div>
        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-clox-border-soft pt-3">
          <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-clox-mute">
            <span>{formatLeadType(lead.type)}</span>
            <span>
              {[lead.state, lead.territory].filter(Boolean).join(' · ') || t('dash')}
            </span>
            <span>{formatDateTime(lead.createdAt)}</span>
          </div>
          <ActionGroup>{sendInviteButton(lead)}{deleteButton(lead)}</ActionGroup>
        </div>
      </div>
    );
  }

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold text-clox-ink sm:text-3xl">
            {t('admin.leadsTitle')}
          </h1>
          <p className="mt-2 text-sm text-clox-mute">{t('totalCount', { count: total })}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {items.length > 0 ? (
            <ViewModeToggle value={viewMode} onChange={setViewMode} />
          ) : null}
          <Button
            type="button"
            variant="secondary"
            onClick={() => setTestLeadOpen(true)}
            disabled={busy}
          >
            <Plus className="mr-1.5 h-4 w-4" aria-hidden />
            {t('admin.addTestLead', { defaultValue: 'Add test lead' })}
          </Button>
          <Button
            type="button"
            variant="primary"
            onClick={() => {
              setIncludeAlreadyInvited(false);
              setBulkInviteOpen(true);
            }}
            disabled={busy || total === 0}
          >
            <Send className="mr-1.5 h-4 w-4" aria-hidden />
            {t('admin.sendInviteAll', { defaultValue: 'Send invite to all' })}
          </Button>
          <Button variant="secondary" onClick={() => void onExport()} disabled={exporting}>
            {exporting ? t('loading') : t('admin.exportCsv')}
          </Button>
        </div>
      </div>

      <div className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4 sm:items-end">
        <label className="mb-0 block">
          <span className="mb-1.5 block text-[12.5px] font-semibold text-clox-ink">
            {t('search')}
          </span>
          <input
            className="clox-field-control"
            placeholder={t('admin.searchPlaceholder')}
            value={searchDraft}
            onChange={(event) => setSearchDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') applySearch();
            }}
          />
        </label>
        <Select
          className="mb-0"
          label={t('admin.colType')}
          value={type}
          onChange={(event) => updateFilter('type', event.target.value)}
        >
          <option value="">{t('admin.allTypes')}</option>
          {LEAD_TYPE_KEYS.map((value) => (
            <option key={value} value={value}>
              {t(`leadTypes.${value}`)}
            </option>
          ))}
        </Select>
        <Select
          className="mb-0"
          label={t('admin.colStatus')}
          value={status}
          onChange={(event) => updateFilter('status', event.target.value)}
        >
          <option value="">{t('admin.allStatuses')}</option>
          {LEAD_STATUS_KEYS.map((value) => (
            <option key={value} value={value}>
              {t(`leadStatuses.${value}`)}
            </option>
          ))}
        </Select>
        <Button variant="primary" onClick={applySearch}>
          {t('search')}
        </Button>
      </div>

      {leadsQuery.isLoading ? (
        <div className="mt-8">
          <LoadingBlock label={t('loading')} />
        </div>
      ) : null}

      {leadsQuery.isError ? (
        <Notice tone="error" className="mt-8">
          {getErrorDetail(leadsQuery.error)}
        </Notice>
      ) : null}

      {!leadsQuery.isLoading && !leadsQuery.isError ? (
        <>
          {items.length === 0 ? (
            <div className="mt-6">
              <EmptyBlock title={t('admin.noLeads')} description={t('admin.noLeadsHint')} />
            </div>
          ) : viewMode === 'grid' ? (
            <div className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
              {items.map((lead) => (
                <div key={lead.id} className="min-w-0 h-full">
                  {renderLeadCard(lead)}
                </div>
              ))}
            </div>
          ) : (
            <ResponsiveDataView
              className="mt-6"
              cards={
                <DataCardList
                  items={items}
                  getKey={(lead) => lead.id}
                  renderItem={renderLeadCard}
                />
              }
              table={
                <DataTable
                  minWidthClassName="min-w-[52rem]"
                  headers={[
                    t('admin.colLead'),
                    t('admin.colType'),
                    t('admin.colStatus'),
                    t('admin.colLocation'),
                    t('admin.colCreated'),
                    t('admin.colActions'),
                  ]}
                  headerClassNames={[
                    undefined,
                    undefined,
                    undefined,
                    undefined,
                    undefined,
                    'text-right',
                  ]}
                >
                  {items.map((lead) => (
                    <tr
                      key={lead.id}
                      className="border-t border-clox-border-soft hover:bg-clox-surface-alt/60"
                    >
                      <td className="px-4 py-3">
                        <Link
                          to={`/leads/${lead.id}`}
                          className="font-medium text-clox-ink hover:text-clox-orange block"
                        >
                          {lead.companyName || lead.email}
                          {lead.priority ? (
                            <span className="ml-2 text-xs text-clox-orange">★</span>
                          ) : null}
                        </Link>
                        <div className="mt-0.5 flex flex-col gap-0.5">
                          <EmailLink email={lead.email} maxWidthClassName="max-w-[200px]" />
                          {lead.phone ? <PhoneLink phone={lead.phone} /> : null}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-clox-mute">{formatLeadType(lead.type)}</td>
                      <td className="px-4 py-3">{statusSelect(lead)}</td>
                      <td className="px-4 py-3 text-clox-mute">
                        {[lead.state, lead.territory].filter(Boolean).join(' · ') || t('dash')}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-clox-mute">
                        {formatDateTime(lead.createdAt)}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <ActionGroup>{sendInviteButton(lead)}{deleteButton(lead)}</ActionGroup>
                      </td>
                    </tr>
                  ))}
                </DataTable>
              }
            />
          )}
        </>
      ) : null}

      {items.length > 0 ? (
        <PaginationBar
          page={page}
          totalPages={totalPages}
          totalCount={total}
          disabled={busy}
          onPageChange={(p) => updateFilter('page', String(p))}
        />
      ) : null}

      {/* Add Test Lead Modal */}
      <Modal
        open={testLeadOpen}
        onClose={() => setTestLeadOpen(false)}
        title={t('admin.addTestLeadTitle', { defaultValue: 'Add test lead' })}
        description={t('admin.addTestLeadDesc', {
          defaultValue:
            'Create a test lead (e.g. using your own email) to verify launch invitation emails before importing pre-launch data.',
        })}
        busy={createLeadMutation.isPending}
        footer={
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="secondary"
              disabled={createLeadMutation.isPending}
              onClick={() => setTestLeadOpen(false)}
            >
              {t('cancel')}
            </Button>
            <Button
              type="button"
              variant="primary"
              disabled={createLeadMutation.isPending || !newLeadForm.email.trim()}
              onClick={() => createLeadMutation.mutate()}
            >
              {createLeadMutation.isPending
                ? t('loading')
                : t('admin.createLeadBtn', { defaultValue: 'Add lead' })}
            </Button>
          </div>
        }
      >
        <div className="space-y-4">
          <Select
            label={t('admin.colType')}
            value={newLeadForm.type}
            onChange={(e) =>
              setNewLeadForm((prev) => ({ ...prev, type: e.target.value as LeadType }))
            }
          >
            {LEAD_TYPE_KEYS.map((value) => (
              <option key={value} value={value}>
                {t(`leadTypes.${value}`)}
              </option>
            ))}
          </Select>

          <Field
            label="Email *"
            type="email"
            placeholder="you@example.com"
            value={newLeadForm.email}
            onChange={(e) => setNewLeadForm((prev) => ({ ...prev, email: e.target.value }))}
          />

          <Field
            label="Company name"
            placeholder="Acme Freight Pty Ltd"
            value={newLeadForm.companyName}
            onChange={(e) =>
              setNewLeadForm((prev) => ({ ...prev, companyName: e.target.value }))
            }
          />

          <div className="grid gap-3 sm:grid-cols-2">
            <Field
              label="Phone"
              placeholder="0412 345 678"
              value={newLeadForm.phone}
              onChange={(e) => setNewLeadForm((prev) => ({ ...prev, phone: e.target.value }))}
            />
            <Select
              label="State"
              value={newLeadForm.state}
              onChange={(e) => setNewLeadForm((prev) => ({ ...prev, state: e.target.value }))}
            >
              <option value="">Select state</option>
              {['VIC', 'NSW', 'QLD', 'WA', 'SA', 'TAS', 'ACT', 'NT'].map((st) => (
                <option key={st} value={st}>
                  {st}
                </option>
              ))}
            </Select>
          </div>

          <Field
            label="Territory (optional)"
            placeholder="Melbourne Metro"
            value={newLeadForm.territory}
            onChange={(e) =>
              setNewLeadForm((prev) => ({ ...prev, territory: e.target.value }))
            }
          />
        </div>
      </Modal>

      {/* Bulk Send Launch Invites Modal */}
      <Modal
        open={bulkInviteOpen}
        onClose={() => setBulkInviteOpen(false)}
        title={t('admin.bulkInviteTitle', { defaultValue: 'Send launch invites to all leads' })}
        description={t('admin.bulkInviteDesc', {
          defaultValue:
            'Sends role-tailored CLOX launch invitation emails to matching leads and marks them as Invited.',
        })}
        busy={bulkInviteMutation.isPending}
        footer={
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="secondary"
              disabled={bulkInviteMutation.isPending}
              onClick={() => setBulkInviteOpen(false)}
            >
              {t('cancel')}
            </Button>
            <Button
              type="button"
              variant="primary"
              disabled={bulkInviteMutation.isPending}
              onClick={() => bulkInviteMutation.mutate()}
            >
              {bulkInviteMutation.isPending
                ? t('admin.sendingInvites', { defaultValue: 'Sending invites…' })
                : t('admin.confirmSendAll', { defaultValue: 'Send invites now' })}
            </Button>
          </div>
        }
      >
        <div className="space-y-3 text-sm text-clox-ink">
          <div className="rounded-clox-sm border border-clox-border bg-clox-surface-alt/50 p-3 text-xs space-y-1">
            <p>
              <strong>Active scope:</strong> {total} lead(s) matched
              {type ? ` · Type: ${formatLeadType(type)}` : ' · All types'}
              {status ? ` · Status: ${formatLeadStatus(status)}` : ' · All statuses'}
              {q ? ` · Search: "${q}"` : ''}
            </p>
            <p className="text-clox-mute">
              Leads already Onboarded, Provisioned, Rejected, or Duplicate are always skipped.
            </p>
          </div>

          <label className="flex items-start gap-2 text-xs text-clox-ink cursor-pointer">
            <input
              type="checkbox"
              className="mt-0.5 h-4 w-4 accent-clox-orange"
              checked={includeAlreadyInvited}
              onChange={(e) => setIncludeAlreadyInvited(e.target.checked)}
            />
            <span>
              Include leads already marked <strong>Invited</strong> (resend launch email)
            </span>
          </label>
        </div>
      </Modal>
    </div>
  );
}
