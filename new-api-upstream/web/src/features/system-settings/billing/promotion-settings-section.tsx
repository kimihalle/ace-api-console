/*
Copyright (C) 2023-2026 QuantumNous

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU Affero General Public License as
published by the Free Software Foundation, either version 3 of the
License, or (at your option) any later version.

This program is distributed in the hope that it will be useful,
but WITHOUT ANY WARRANTY; without even the implied warranty of
MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
GNU Affero General Public License for more details.

You should have received a copy of the GNU Affero General Public License
along with this program. If not, see <https://www.gnu.org/licenses/>.

For commercial licensing, please contact support@quantumnous.com
*/
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  ArrowLeft,
  ArrowRight,
  ImagePlus,
  Pencil,
  Plus,
  Search,
  Trash2,
  Upload,
} from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import { CopyButton } from '@/components/copy-button'
import { ErrorState } from '@/components/error-state'
import { LoadingState } from '@/components/loading-state'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import {
  createPromotionTier,
  deletePromotionTier,
  getManagedInviteCodes,
  getPromotionAdminData,
  savePromotionSettings,
  updateManagedInviteCode,
  updatePromotionTier,
} from '@/features/promotion/api'
import type {
  ManagedInviteCode,
  PromotionSettings,
  PromotionTier,
} from '@/features/promotion/types'
import { uploadSiteLogo } from '@/features/system-settings/api'
import { getCurrencyLabel } from '@/lib/currency'
import {
  formatQuota,
  parseQuotaFromDollars,
  quotaUnitsToEditableAmount,
} from '@/lib/format'
import { handleServerError } from '@/lib/handle-server-error'
import { requireServerSuccess } from '@/lib/server-error-message'

import { SettingsSection } from '../components/settings-section'

interface TierDraft {
  id?: number
  name: string
  enabled: boolean
  signup_gift_quota: number
  inviter_gift_quota: number
  gift_validity_days: number
  allowed_groups: string[]
}

const emptyTier: TierDraft = {
  name: '',
  enabled: true,
  signup_gift_quota: 0,
  inviter_gift_quota: 0,
  gift_validity_days: 0,
  allowed_groups: [],
}

function parseGroups(value: string): string[] {
  try {
    const parsed: unknown = JSON.parse(value)
    return Array.isArray(parsed)
      ? parsed.filter((group): group is string => typeof group === 'string')
      : []
  } catch {
    return []
  }
}

function toTierDraft(tier: PromotionTier): TierDraft {
  return {
    id: tier.id,
    name: tier.name,
    enabled: tier.enabled,
    signup_gift_quota: tier.signup_gift_quota,
    inviter_gift_quota: tier.inviter_gift_quota,
    gift_validity_days: tier.gift_validity_days,
    allowed_groups: parseGroups(tier.allowed_groups),
  }
}

function inviteLink(code: string) {
  return `${window.location.origin}/sign-up?aff=${encodeURIComponent(code)}`
}

export function PromotionSettingsSection() {
  const { t } = useTranslation()
  const queryClient = useQueryClient()
  const [settingsDraft, setSettingsDraft] = useState<PromotionSettings | null>(
    null
  )
  const [tierDraft, setTierDraft] = useState<TierDraft | null>(null)
  const [keyword, setKeyword] = useState('')
  const [page, setPage] = useState(1)
  const [editingCode, setEditingCode] = useState<number | null>(null)
  const [codeDraft, setCodeDraft] = useState('')
  const promoIconInputRef = useRef<HTMLInputElement>(null)
  const [promoIconUploading, setPromoIconUploading] = useState(false)

  const adminQuery = useQuery({
    queryKey: ['promotion', 'admin'],
    queryFn: async () =>
      requireServerSuccess(await getPromotionAdminData()).data,
  })
  const codeQuery = useQuery({
    queryKey: ['promotion', 'codes', keyword, page],
    queryFn: async () =>
      requireServerSuccess(
        await getManagedInviteCodes({ keyword, p: page, page_size: 10 })
      ).data,
  })

  useEffect(() => {
    if (adminQuery.data) setSettingsDraft(adminQuery.data.settings)
  }, [adminQuery.data])

  const invalidateAdmin = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: ['promotion', 'admin'] }),
      queryClient.invalidateQueries({ queryKey: ['promotion', 'codes'] }),
      queryClient.invalidateQueries({ queryKey: ['pricing'] }),
    ])

  const settingsMutation = useMutation({
    mutationFn: savePromotionSettings,
    onSuccess: () => {
      toast.success(t('Promotion settings saved'))
      void invalidateAdmin()
    },
    onError: (error) => handleServerError(error),
  })
  const tierMutation = useMutation({
    mutationFn: async (draft: TierDraft) => {
      const { id, ...payload } = draft
      return id
        ? updatePromotionTier(id, payload)
        : createPromotionTier(payload)
    },
    onSuccess: () => {
      setTierDraft(null)
      toast.success(t('Promotion tier saved'))
      void invalidateAdmin()
    },
    onError: (error) => handleServerError(error),
  })
  const deleteMutation = useMutation({
    mutationFn: deletePromotionTier,
    onSuccess: () => {
      toast.success(t('Promotion tier deleted'))
      void invalidateAdmin()
    },
    onError: (error) => handleServerError(error),
  })
  const codeMutation = useMutation({
    mutationFn: updateManagedInviteCode,
    onSuccess: () => {
      setEditingCode(null)
      toast.success(t('Invitation code updated'))
      void invalidateAdmin()
    },
    onError: (error) => handleServerError(error),
  })

  const tiers = adminQuery.data?.tiers ?? []
  const enabledTiers = tiers.filter((tier) => tier.enabled)
  const groupNames = useMemo(
    () =>
      Object.keys(adminQuery.data?.group_ratios ?? {})
        .filter((group) => group !== 'auto')
        .sort((a, b) => a.localeCompare(b)),
    [adminQuery.data?.group_ratios]
  )
  const unavailableTierGroups = useMemo(
    () =>
      tierDraft?.allowed_groups.filter(
        (group) => !groupNames.includes(group)
      ) ?? [],
    [groupNames, tierDraft?.allowed_groups]
  )
  const tierGroupOptions = useMemo(
    () => [...new Set([...unavailableTierGroups, ...groupNames])],
    [groupNames, unavailableTierGroups]
  )

  if (adminQuery.isPending || codeQuery.isPending) {
    return <LoadingState />
  }
  if (adminQuery.isError || codeQuery.isError) {
    return (
      <ErrorState
        title={t('Failed to load settings')}
        onRetry={() => {
          void adminQuery.refetch()
          void codeQuery.refetch()
        }}
      />
    )
  }

  function saveSettings() {
    if (!settingsDraft) return
    settingsMutation.mutate(settingsDraft)
  }

  async function uploadPromoIcon(file: File) {
    const supportedTypes = ['image/png', 'image/jpeg', 'image/webp']
    if (
      file.size === 0 ||
      file.size > 2 * 1024 * 1024 ||
      (file.type && !supportedTypes.includes(file.type))
    ) {
      toast.error(
        t('Use a PNG, JPEG or WebP image up to 2 MB and 2048 × 2048 pixels.')
      )
      return
    }
    setPromoIconUploading(true)
    try {
      const promo_icon_url = await uploadSiteLogo(file)
      setSettingsDraft((current) =>
        current ? { ...current, promo_icon_url } : current
      )
      toast.success(
        t('Invitation gift icon uploaded. Save settings to publish it.')
      )
    } catch (error) {
      handleServerError(error)
    } finally {
      setPromoIconUploading(false)
    }
  }

  function startEditingCode(item: ManagedInviteCode) {
    setEditingCode(item.user_id)
    setCodeDraft(item.code)
  }

  function saveCode(
    item: ManagedInviteCode,
    patch: Partial<ManagedInviteCode>
  ) {
    codeMutation.mutate({ ...item, ...patch, code: patch.code ?? '' })
  }

  return (
    <div className='flex flex-col gap-8'>
      <SettingsSection title={t('Invitation program settings')}>
        {settingsDraft && (
          <div className='grid gap-5 border-b pb-6 md:grid-cols-2'>
            <div className='flex items-start justify-between gap-4 md:col-span-2'>
              <div className='space-y-1'>
                <Label htmlFor='promotion-enabled'>
                  {t('Enable invitation gifts')}
                </Label>
                <p className='text-muted-foreground text-xs'>
                  {t(
                    'New user and referral rewards are issued as group-limited gift balance.'
                  )}
                </p>
              </div>
              <Switch
                id='promotion-enabled'
                checked={settingsDraft.enabled}
                onCheckedChange={(enabled) =>
                  setSettingsDraft({ ...settingsDraft, enabled })
                }
              />
            </div>

            <div className='grid gap-2'>
              <Label htmlFor='promotion-default-tier'>
                {t('Default invitation tier')}
              </Label>
              <Select
                value={String(settingsDraft.default_tier_id || '')}
                disabled={enabledTiers.length === 0}
                onValueChange={(value) =>
                  setSettingsDraft({
                    ...settingsDraft,
                    default_tier_id: Number(value),
                  })
                }
              >
                <SelectTrigger id='promotion-default-tier' className='w-full'>
                  <SelectValue
                    placeholder={t(
                      enabledTiers.length === 0
                        ? 'No enabled invitation tiers'
                        : 'Select a tier'
                    )}
                  >
                    {(value) =>
                      enabledTiers.find((tier) => tier.id === Number(value))
                        ?.name ??
                      (value == null ? '' : String(value))
                    }
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {enabledTiers.map((tier) => (
                    <SelectItem key={tier.id} value={String(tier.id)}>
                      {tier.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {settingsDraft.default_tier_id > 0 && (
                <div className='space-y-1'>
                  <p className='text-muted-foreground text-xs'>
                    {t(
                      'All users follow this tier unless a tier is explicitly assigned to their invitation code. This applies to existing users and new registrations.'
                    )}
                  </p>
                  <p className='text-muted-foreground text-xs'>
                    {t(
                      'The current default tier cannot be deleted. Select another enabled tier and save settings first.'
                    )}
                  </p>
                </div>
              )}
              {enabledTiers.length === 0 && (
                <div className='flex flex-wrap items-center justify-between gap-2 rounded-md border border-dashed p-3'>
                  <p className='text-muted-foreground text-xs'>
                    {t(
                      'Create and enable an invitation tier before selecting the default.'
                    )}
                  </p>
                  <Button
                    type='button'
                    variant='outline'
                    size='sm'
                    onClick={() => setTierDraft({ ...emptyTier })}
                  >
                    <Plus />
                    {t('Create tier')}
                  </Button>
                </div>
              )}
            </div>

            <div className='grid gap-2'>
              <Label htmlFor='promotion-trial-tab'>
                {t('Gift balance tab name')}
              </Label>
              <Input
                id='promotion-trial-tab'
                maxLength={32}
                value={settingsDraft.trial_tab_name}
                onChange={(event) =>
                  setSettingsDraft({
                    ...settingsDraft,
                    trial_tab_name: event.currentTarget.value,
                  })
                }
              />
            </div>

            <div className='grid gap-2'>
              <Label htmlFor='promotion-paid-tab'>
                {t('Paid balance tab name')}
              </Label>
              <Input
                id='promotion-paid-tab'
                maxLength={32}
                value={settingsDraft.paid_tab_name}
                onChange={(event) =>
                  setSettingsDraft({
                    ...settingsDraft,
                    paid_tab_name: event.currentTarget.value,
                  })
                }
              />
            </div>

            <div className='flex items-start justify-between gap-4 border-t pt-5 md:col-span-2'>
              <div className='space-y-1'>
                <Label htmlFor='promotion-icon-enabled'>
                  {t('Show floating invitation gift icon')}
                </Label>
                <p className='text-muted-foreground text-xs'>
                  {t(
                    'Show a small clickable gift icon at the lower-right of the customer console. Clicking it opens the invitation page.'
                  )}
                </p>
              </div>
              <Switch
                id='promotion-icon-enabled'
                checked={settingsDraft.promo_icon_enabled}
                disabled={!settingsDraft.promo_icon_url || promoIconUploading}
                onCheckedChange={(promo_icon_enabled) =>
                  setSettingsDraft({ ...settingsDraft, promo_icon_enabled })
                }
              />
            </div>

            <div className='grid gap-2 md:col-span-2'>
              <Label htmlFor='promotion-icon-upload'>
                {t('Invitation gift icon image')}
              </Label>
              <div className='flex flex-wrap items-center gap-3'>
                {settingsDraft.promo_icon_url ? (
                  <img
                    src={settingsDraft.promo_icon_url}
                    alt={t('Invitation gift icon preview')}
                    className='bg-muted/40 h-14 w-14 rounded-lg border object-contain p-1'
                  />
                ) : (
                  <div className='text-muted-foreground flex h-14 w-14 items-center justify-center rounded-lg border border-dashed'>
                    <ImagePlus className='size-5' aria-hidden='true' />
                  </div>
                )}
                <Input
                  id='promotion-icon-upload'
                  ref={promoIconInputRef}
                  type='file'
                  accept='image/png,image/jpeg,image/webp'
                  className='sr-only'
                  disabled={promoIconUploading || settingsMutation.isPending}
                  onChange={(event) => {
                    const file = event.currentTarget.files?.[0]
                    event.currentTarget.value = ''
                    if (file) void uploadPromoIcon(file)
                  }}
                />
                <Button
                  type='button'
                  variant='outline'
                  size='sm'
                  disabled={promoIconUploading || settingsMutation.isPending}
                  onClick={() => promoIconInputRef.current?.click()}
                >
                  <Upload />
                  {t(promoIconUploading ? 'Uploading…' : 'Upload image')}
                </Button>
                {settingsDraft.promo_icon_url && (
                  <Button
                    type='button'
                    variant='ghost'
                    size='sm'
                    disabled={promoIconUploading || settingsMutation.isPending}
                    onClick={() =>
                      setSettingsDraft({
                        ...settingsDraft,
                        promo_icon_url: '',
                        promo_icon_enabled: false,
                      })
                    }
                  >
                    <Trash2 />
                    {t('Remove image')}
                  </Button>
                )}
              </div>
              <p className='text-muted-foreground text-xs'>
                {t(
                  'Use a PNG, JPEG or WebP image up to 2 MB and 2048 × 2048 pixels. For a crisp floating icon, use a square PNG with a transparent background.'
                )}
              </p>
            </div>

            <div className='flex items-end justify-end'>
              <Button
                onClick={saveSettings}
                disabled={
                  settingsMutation.isPending ||
                  promoIconUploading ||
                  enabledTiers.length === 0
                }
              >
                {t('Save settings')}
              </Button>
            </div>
          </div>
        )}
      </SettingsSection>

      <SettingsSection title={t('Invitation tiers')}>
        <div className='flex flex-wrap items-center justify-between gap-3 border-b pb-3'>
          <p className='text-muted-foreground text-sm'>
            {t('Configure gifts, expiry and eligible groups for each tier.')}{' '}
            {t(
              'Groups selected in enabled tiers are hidden from the paid balance tab.'
            )}
          </p>
          <Button onClick={() => setTierDraft({ ...emptyTier })} size='sm'>
            <Plus />
            {t('Add tier')}
          </Button>
        </div>
        <div className='divide-y'>
          {tiers.map((tier) => (
            <div
              key={tier.id}
              className='flex flex-wrap items-center justify-between gap-3 py-3'
            >
              <div className='min-w-48 flex-1'>
                <div className='flex items-center gap-2'>
                  <span className='font-medium'>{tier.name}</span>
                  {tier.id === adminQuery.data?.settings.default_tier_id && (
                    <span className='text-muted-foreground bg-muted rounded-full px-2 py-0.5 text-[10px]'>
                      {t('Default')}
                    </span>
                  )}
                  <span className='text-muted-foreground text-xs'>
                    {tier.enabled ? t('Enabled') : t('Disabled')}
                  </span>
                </div>
                <p className='text-muted-foreground mt-1 text-xs'>
                  {t('New user: {{quota}} · Inviter: {{reward}}', {
                    quota: formatQuota(tier.signup_gift_quota),
                    reward: formatQuota(tier.inviter_gift_quota),
                  })}{' '}
                  ·{' '}
                  {tier.gift_validity_days > 0
                    ? t('{{days}} days', { days: tier.gift_validity_days })
                    : t('No expiry')}
                </p>
                <p className='text-muted-foreground mt-1 text-xs'>
                  {parseGroups(tier.allowed_groups).join(', ') ||
                    t('No eligible groups')}
                </p>
              </div>
              <div className='flex items-center gap-1'>
                <Button
                  variant='ghost'
                  size='icon-sm'
                  aria-label={t('Edit tier {{name}}', { name: tier.name })}
                  onClick={() => setTierDraft(toTierDraft(tier))}
                >
                  <Pencil />
                </Button>
                <Button
                  variant='ghost'
                  size='icon-sm'
                  aria-label={t('Delete tier {{name}}', { name: tier.name })}
                  title={
                    tier.id === adminQuery.data?.settings.default_tier_id
                      ? t(
                          'The current default tier cannot be deleted. Select another enabled tier and save settings first.'
                        )
                      : t('Delete tier {{name}}', { name: tier.name })
                  }
                  disabled={
                    deleteMutation.isPending ||
                    settingsMutation.isPending ||
                    settingsDraft?.default_tier_id !==
                      adminQuery.data?.settings.default_tier_id ||
                    tier.id === adminQuery.data?.settings.default_tier_id
                  }
                  onClick={() => deleteMutation.mutate(tier.id)}
                >
                  <Trash2 />
                </Button>
              </div>
            </div>
          ))}
          {tiers.length === 0 && (
            <p className='text-muted-foreground py-6 text-center text-sm'>
              {t('Create a tier before enabling invitation gifts.')}
            </p>
          )}
        </div>
      </SettingsSection>

      <SettingsSection title={t('Invitation code management')}>
        <div className='flex flex-wrap items-center justify-between gap-3 border-b pb-3'>
          <p className='text-muted-foreground text-sm'>
            {t(
              'Search users, assign invitation tiers, edit codes or disable them.'
            )}
          </p>
          <div className='relative w-full sm:w-72'>
            <Search className='text-muted-foreground absolute top-1/2 left-2.5 size-4 -translate-y-1/2' />
            <Input
              aria-label={t('Search username or invitation code')}
              value={keyword}
              onChange={(event) => {
                setKeyword(event.currentTarget.value)
                setPage(1)
              }}
              className='pl-8'
            />
          </div>
        </div>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t('User')}</TableHead>
              <TableHead>{t('Invitation code')}</TableHead>
              <TableHead>{t('Tier')}</TableHead>
              <TableHead>{t('Enabled')}</TableHead>
              <TableHead className='text-right'>{t('Actions')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {(codeQuery.data?.items ?? []).map((item) => (
              <TableRow key={item.user_id}>
                <TableCell className='max-w-48 truncate'>
                  {item.username}
                </TableCell>
                <TableCell className='min-w-56'>
                  {editingCode === item.user_id ? (
                    <div className='flex items-center gap-1'>
                      <Input
                        aria-label={t('Invitation code')}
                        maxLength={32}
                        value={codeDraft}
                        onChange={(event) =>
                          setCodeDraft(event.currentTarget.value)
                        }
                      />
                      <Button
                        size='sm'
                        disabled={
                          codeMutation.isPending ||
                          !/^[A-Za-z0-9_-]{1,32}$/.test(codeDraft.trim())
                        }
                        onClick={() =>
                          saveCode(item, { code: codeDraft.trim() })
                        }
                      >
                        {t('Save')}
                      </Button>
                    </div>
                  ) : (
                    <div className='flex items-center gap-1'>
                      <code className='font-mono text-xs'>{item.code}</code>
                      <CopyButton
                        value={inviteLink(item.code)}
                        variant='ghost'
                        className='size-7'
                        tooltip={t('Copy invitation link')}
                        aria-label={t('Copy invitation link')}
                      />
                    </div>
                  )}
                </TableCell>
                <TableCell>
                  <Select
                    value={item.tier_id > 0 ? String(item.tier_id) : '0'}
                    onValueChange={(value) =>
                      saveCode(item, { tier_id: Number(value) })
                    }
                  >
                    <SelectTrigger
                      aria-label={t('Tier for {{username}}', {
                        username: item.username,
                      })}
                      className='w-40'
                    >
                      <SelectValue>
                        {(value) => {
                          const tierId = Number(value)
                          if (tierId === 0) {
                            const defaultTier = tiers.find(
                              (tier) =>
                                tier.id ===
                                adminQuery.data?.settings.default_tier_id
                            )
                            return defaultTier?.name
                              ? `${t('Use default tier')} · ${defaultTier.name}`
                              : t('Use default tier')
                          }
                          return (
                            tiers.find((tier) => tier.id === tierId)?.name ??
                            String(value ?? '')
                          )
                        }}
                      </SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value='0'>{t('Use default tier')}</SelectItem>
                      {tiers.map((tier) => (
                        <SelectItem key={tier.id} value={String(tier.id)}>
                          {tier.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </TableCell>
                <TableCell>
                  <Switch
                    aria-label={t('Enable invitation code for {{username}}', {
                      username: item.username,
                    })}
                    checked={item.enabled}
                    disabled={codeMutation.isPending}
                    onCheckedChange={(enabled) => saveCode(item, { enabled })}
                  />
                </TableCell>
                <TableCell className='text-right'>
                  <Button
                    variant='ghost'
                    size='icon-sm'
                    aria-label={t('Edit invitation code')}
                    onClick={() => startEditingCode(item)}
                  >
                    <Pencil />
                  </Button>
                </TableCell>
              </TableRow>
            ))}
            {!codeQuery.isLoading &&
              (codeQuery.data?.items.length ?? 0) === 0 && (
                <TableRow>
                  <TableCell
                    colSpan={5}
                    className='text-muted-foreground h-20 text-center'
                  >
                    {t('No invitation codes found')}
                  </TableCell>
                </TableRow>
              )}
          </TableBody>
        </Table>
        <div className='flex items-center justify-between gap-3'>
          <span className='text-muted-foreground text-xs'>
            {t('{{total}} users', { total: codeQuery.data?.total ?? 0 })}
          </span>
          <div className='flex items-center gap-1'>
            <Button
              variant='outline'
              size='icon-sm'
              aria-label={t('Previous page')}
              disabled={page <= 1 || codeQuery.isFetching}
              onClick={() => setPage((current) => Math.max(1, current - 1))}
            >
              <ArrowLeft />
            </Button>
            <span className='text-muted-foreground px-2 text-xs tabular-nums'>
              {page} /{' '}
              {Math.max(1, Math.ceil((codeQuery.data?.total ?? 0) / 10))}
            </span>
            <Button
              variant='outline'
              size='icon-sm'
              aria-label={t('Next page')}
              disabled={
                page >= Math.ceil((codeQuery.data?.total ?? 0) / 10) ||
                codeQuery.isFetching
              }
              onClick={() => setPage((current) => current + 1)}
            >
              <ArrowRight />
            </Button>
          </div>
        </div>
      </SettingsSection>

      <Dialog
        open={tierDraft !== null}
        onOpenChange={(open) => !open && setTierDraft(null)}
      >
        <DialogContent className='sm:max-w-xl'>
          {tierDraft && (
            <>
              <DialogHeader>
                <DialogTitle>
                  {tierDraft.id
                    ? t('Edit invitation tier')
                    : t('Add invitation tier')}
                </DialogTitle>
                <DialogDescription>
                  {t('Gifts are usable only in the selected model groups.')}
                </DialogDescription>
              </DialogHeader>
              <div className='grid gap-4 sm:grid-cols-2'>
                <div className='grid gap-2 sm:col-span-2'>
                  <Label htmlFor='tier-name'>{t('Tier name')}</Label>
                  <Input
                    id='tier-name'
                    maxLength={32}
                    value={tierDraft.name}
                    onChange={(event) =>
                      setTierDraft({
                        ...tierDraft,
                        name: event.currentTarget.value,
                      })
                    }
                  />
                </div>
                <NumberField
                  id='tier-signup-gift'
                  label={t('Invitee sign-up gift ({{currency}})', {
                    currency: getCurrencyLabel(),
                  })}
                  value={quotaUnitsToEditableAmount(
                    tierDraft.signup_gift_quota
                  )}
                  step='any'
                  onChange={(value) =>
                    setTierDraft({
                      ...tierDraft,
                      signup_gift_quota: parseQuotaFromDollars(value),
                    })
                  }
                />
                <NumberField
                  id='tier-inviter-gift'
                  label={t('Inviter first-top-up gift ({{currency}})', {
                    currency: getCurrencyLabel(),
                  })}
                  value={quotaUnitsToEditableAmount(
                    tierDraft.inviter_gift_quota
                  )}
                  step='any'
                  onChange={(value) =>
                    setTierDraft({
                      ...tierDraft,
                      inviter_gift_quota: parseQuotaFromDollars(value),
                    })
                  }
                />
                <NumberField
                  id='tier-validity'
                  label={t('Gift validity days (0 = no expiry)')}
                  value={tierDraft.gift_validity_days}
                  onChange={(value) =>
                    setTierDraft({ ...tierDraft, gift_validity_days: value })
                  }
                />
                <div className='flex items-center justify-between gap-3'>
                  <Label htmlFor='tier-enabled'>{t('Tier enabled')}</Label>
                  <Switch
                    id='tier-enabled'
                    checked={tierDraft.enabled}
                    onCheckedChange={(enabled) =>
                      setTierDraft({ ...tierDraft, enabled })
                    }
                  />
                </div>
                <fieldset className='grid gap-2 sm:col-span-2'>
                  <legend className='text-sm font-medium'>
                    {t('Gift-eligible groups')}
                  </legend>
                  {unavailableTierGroups.length > 0 && (
                    <p className='text-destructive text-xs' role='alert'>
                      {t(
                        'This tier includes groups that are no longer available. Uncheck them before saving.'
                      )}
                    </p>
                  )}
                  <div className='grid max-h-44 grid-cols-2 gap-2 overflow-y-auto rounded-md border p-3 sm:grid-cols-3'>
                    {tierGroupOptions.map((group) => {
                      const checked = tierDraft.allowed_groups.includes(group)
                      const unavailable = !groupNames.includes(group)
                      return (
                        <Label
                          key={group}
                          className='flex min-w-0 items-center gap-2 text-sm font-normal'
                        >
                          <Checkbox
                            checked={checked}
                            onCheckedChange={(value) =>
                              setTierDraft({
                                ...tierDraft,
                                allowed_groups: value
                                  ? [
                                      ...new Set([
                                        ...tierDraft.allowed_groups,
                                        group,
                                      ]),
                                    ]
                                  : tierDraft.allowed_groups.filter(
                                      (item) => item !== group
                                    ),
                              })
                            }
                          />
                          <span className='truncate'>
                            {group}
                            {unavailable && (
                              <span className='text-destructive ml-1 text-xs'>
                                {t('Deleted / unavailable')}
                              </span>
                            )}
                          </span>
                        </Label>
                      )
                    })}
                    {tierGroupOptions.length === 0 && (
                      <span className='text-muted-foreground text-xs'>
                        {t('No model groups are configured.')}
                      </span>
                    )}
                  </div>
                </fieldset>
              </div>
              <DialogFooter>
                <Button variant='outline' onClick={() => setTierDraft(null)}>
                  {t('Cancel')}
                </Button>
                <Button
                  disabled={
                    tierMutation.isPending ||
                    !tierDraft.name.trim() ||
                    unavailableTierGroups.length > 0 ||
                    ((tierDraft.signup_gift_quota > 0 ||
                      tierDraft.inviter_gift_quota > 0) &&
                      tierDraft.allowed_groups.length === 0)
                  }
                  onClick={() => tierMutation.mutate(tierDraft)}
                >
                  {t('Save tier')}
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  )
}

function NumberField(props: {
  id: string
  label: string
  value: number
  step?: number | 'any'
  onChange: (value: number) => void
}) {
  return (
    <div className='grid gap-2'>
      <Label htmlFor={props.id}>{props.label}</Label>
      <Input
        id={props.id}
        type='number'
        min={0}
        step={props.step ?? 1}
        value={props.value}
        onChange={(event) =>
          props.onChange(Math.max(0, event.currentTarget.valueAsNumber || 0))
        }
      />
    </div>
  )
}
