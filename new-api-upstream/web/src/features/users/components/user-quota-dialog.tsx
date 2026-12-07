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
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import { Dialog } from '@/components/dialog'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { getCurrencyDisplay, getCurrencyLabel } from '@/lib/currency'
import { formatQuota, parseQuotaFromDollars } from '@/lib/format'
import { handleServerError } from '@/lib/handle-server-error'
import { cn } from '@/lib/utils'

import { adjustUserQuota } from '../api'
import type { QuotaAdjustMode } from '../types'

interface UserQuotaDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  userId: number
  currentQuota: number
  balanceType: 'quota' | 'gift'
  groups?: string[]
  currentGroup?: string
  onSuccess: () => void
}

export function UserQuotaDialog(props: UserQuotaDialogProps) {
  const { t } = useTranslation()
  const [mode, setMode] = useState<QuotaAdjustMode>('add')
  const [amount, setAmount] = useState('')
  const [selectedGroups, setSelectedGroups] = useState<string[]>([])
  const [loading, setLoading] = useState(false)

  const { meta: currencyMeta } = getCurrencyDisplay()
  const currencyLabel = getCurrencyLabel()
  const tokensOnly = currencyMeta.kind === 'tokens'

  const amountValue = Number.parseFloat(amount) || 0
  const quotaValue = parseQuotaFromDollars(Math.abs(amountValue))
  const overrideQuota = parseQuotaFromDollars(amountValue)
  const groupOptions = [
    ...new Set([
      ...(props.groups ?? []),
      ...(props.currentGroup ? [props.currentGroup] : []),
    ]),
  ]
  const needsGiftGroups =
    props.balanceType === 'gift' &&
    (mode === 'add' ||
      (mode === 'override' && overrideQuota > props.currentQuota))
  const balanceLabel =
    props.balanceType === 'gift'
      ? t('Current gift balance')
      : t('Current quota')
  const failureMessage =
    props.balanceType === 'gift'
      ? t('Failed to adjust gift balance')
      : t('Failed to adjust quota')

  // Start with the user's current group when opening a gift adjustment. Keep
  // a deliberate selection if the operator changes the operation mode.
  useEffect(() => {
    if (props.open) {
      setSelectedGroups(props.currentGroup ? [props.currentGroup] : [])
    }
  }, [props.open, props.currentGroup, props.userId, props.balanceType])

  const getPreviewText = () => {
    const current = props.currentQuota
    const val = quotaValue
    switch (mode) {
      case 'add':
        return `${balanceLabel}: ${formatQuota(current)}  +${formatQuota(val)} = ${formatQuota(current + val)}`
      case 'subtract':
        return `${balanceLabel}: ${formatQuota(current)}  -${formatQuota(val)} = ${formatQuota(current - val)}`
      case 'override': {
        return `${balanceLabel}: ${formatQuota(current)} → ${formatQuota(overrideQuota)}`
      }
      default:
        return ''
    }
  }

  const handleConfirm = async () => {
    if (!amount && mode !== 'override') return
    if (props.balanceType === 'gift' && amountValue < 0) return
    if (quotaValue <= 0 && mode !== 'override') return
    if (needsGiftGroups && selectedGroups.length === 0) {
      toast.error(t('Select at least one group for the gift balance'))
      return
    }

    setLoading(true)
    try {
      const value =
        mode === 'override' ? parseQuotaFromDollars(amountValue) : quotaValue
      const result = await adjustUserQuota({
        id: props.userId,
        action: 'add_quota',
        mode,
        value: mode === 'override' ? value : Math.abs(value),
        balance_type: props.balanceType,
        ...(needsGiftGroups ? { groups: selectedGroups } : {}),
      })
      if (result.success) {
        toast.success(
          props.balanceType === 'gift'
            ? t('Gift balance adjusted successfully')
            : t('Quota adjusted successfully')
        )
        setAmount('')
        setMode('add')
        setSelectedGroups(props.currentGroup ? [props.currentGroup] : [])
        props.onOpenChange(false)
        props.onSuccess()
      } else {
        handleServerError(result, failureMessage)
      }
    } catch (e: unknown) {
      handleServerError(e, failureMessage)
    } finally {
      setLoading(false)
    }
  }

  const handleCancel = () => {
    setAmount('')
    setMode('add')
    setSelectedGroups(props.currentGroup ? [props.currentGroup] : [])
    props.onOpenChange(false)
  }

  const placeholder = tokensOnly
    ? t('Enter amount in tokens')
    : t('Enter amount in {{currency}}', { currency: currencyLabel })

  return (
    <Dialog
      open={props.open}
      onOpenChange={props.onOpenChange}
      title={
        props.balanceType === 'gift'
          ? t('Adjust Gift Balance')
          : t('Adjust Quota')
      }
      description={t('Select an operation mode and enter the amount')}
      contentHeight='auto'
      bodyClassName='space-y-4'
      footer={
        <>
          <Button variant='outline' onClick={handleCancel}>
            {t('Cancel')}
          </Button>
          <Button onClick={handleConfirm} disabled={loading}>
            {loading ? t('Processing...') : t('Confirm')}
          </Button>
        </>
      }
    >
      <div className='space-y-4'>
        <div className='text-muted-foreground text-sm'>{getPreviewText()}</div>

        <div className='space-y-2'>
          <Label>{t('Mode')}</Label>
          <div className='flex gap-1'>
            {(['add', 'subtract', 'override'] as const).map((m) => (
              <Button
                key={m}
                type='button'
                variant='outline'
                size='sm'
                className={cn(
                  mode === m &&
                    'bg-primary text-primary-foreground hover:bg-primary/90 hover:text-primary-foreground'
                )}
                onClick={() => {
                  setMode(m)
                  setAmount('')
                }}
              >
                {m === 'add' && t('Add')}
                {!(m === 'add') && m === 'subtract' && t('Subtract')}
                {!(m === 'add') && !(m === 'subtract') && t('Override')}
              </Button>
            ))}
          </div>
        </div>

        <div className='space-y-2'>
          <Label>
            {t('Amount')} ({currencyLabel})
          </Label>
          <Input
            type='number'
            step={tokensOnly ? 1 : 0.000001}
            min={props.balanceType === 'gift' ? 0 : undefined}
            placeholder={placeholder}
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') handleConfirm()
            }}
          />
        </div>

        {needsGiftGroups && (
          <div className='space-y-2'>
            <div>
              <Label>{t('Gift-eligible groups')}</Label>
              <p className='text-muted-foreground mt-1 text-xs'>
                {t('Gifts are usable only in the selected model groups.')}
              </p>
            </div>
            {groupOptions.length === 0 ? (
              <p className='text-muted-foreground rounded-md border p-3 text-sm'>
                {t('No model groups are configured.')}
              </p>
            ) : (
              <div className='max-h-40 space-y-2 overflow-y-auto rounded-md border p-3'>
                {groupOptions.map((group) => (
                  <label
                    key={group}
                    className='flex cursor-pointer items-center gap-2 text-sm'
                  >
                    <Checkbox
                      checked={selectedGroups.includes(group)}
                      onCheckedChange={(checked) =>
                        setSelectedGroups((current) => {
                          if (checked === true && !current.includes(group)) {
                            return [...current, group]
                          }
                          if (checked === true) return current
                          return current.filter((item) => item !== group)
                        })
                      }
                    />
                    <span>{group}</span>
                  </label>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </Dialog>
  )
}
