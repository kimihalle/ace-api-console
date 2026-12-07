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
import { Gift, Pencil, Plus, Trash2 } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { Button } from '@/components/ui/button'
import { StatusBadge } from '@/components/status-badge'
import { formatNumber } from '@/lib/format'

import { safeJsonParseWithValidation } from '../utils/json-parser'
import { isObjectRecord } from '../utils/json-validators'
import { AmountBonusDialog, type AmountBonusData } from './amount-bonus-dialog'

type AmountBonusVisualEditorProps = {
  value: string
  onChange: (value: string) => void
}

export function AmountBonusVisualEditor({
  value,
  onChange,
}: AmountBonusVisualEditorProps) {
  const { t, i18n } = useTranslation()
  const [dialogOpen, setDialogOpen] = useState(false)
  const [editData, setEditData] = useState<AmountBonusData | null>(null)

  const bonuses = useMemo(() => {
    const parsed = safeJsonParseWithValidation<Record<string, unknown>>(value, {
      fallback: {},
      validator: isObjectRecord,
      validatorMessage: 'Amount bonus must be a JSON object',
      context: 'amount bonuses',
    })

    return Object.entries(parsed)
      .map(([amount, bonus]) => ({
        amount: Number(amount),
        bonus: typeof bonus === 'number' ? bonus : Number.parseFloat(String(bonus)),
      }))
      .filter(
        (item) =>
          Number.isFinite(item.amount) &&
          item.amount > 0 &&
          Number.isFinite(item.bonus) &&
          item.bonus > 0
      )
      .sort((a, b) => a.amount - b.amount)
  }, [value])

  const handleSave = (data: AmountBonusData) => {
    const bonusMap = safeJsonParseWithValidation<Record<string, unknown>>(
      value,
      { fallback: {}, validator: isObjectRecord, silent: true }
    )
    if (editData && editData.amount !== data.amount) {
      delete bonusMap[String(editData.amount)]
    }
    bonusMap[String(data.amount)] = data.bonus
    onChange(JSON.stringify(bonusMap, null, 2))
  }

  const handleDelete = (amount: number) => {
    const bonusMap = safeJsonParseWithValidation<Record<string, unknown>>(
      value,
      { fallback: {}, validator: isObjectRecord, silent: true }
    )
    delete bonusMap[String(amount)]
    onChange(JSON.stringify(bonusMap, null, 2))
  }

  const openAdd = () => {
    setEditData(null)
    setDialogOpen(true)
  }

  const openEdit = (bonus: AmountBonusData) => {
    setEditData(bonus)
    setDialogOpen(true)
  }

  return (
    <div className='space-y-4'>
      <div className='flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between'>
        <p className='text-muted-foreground text-sm'>
          {t(
            'Match the key to an exact recharge option in its configured unit. Bonus values are fixed USD amounts.'
          )}
        </p>
        <Button
          type='button'
          onClick={openAdd}
          size='sm'
          className='w-full sm:w-auto'
        >
          <Plus className='h-4 w-4 sm:mr-2' />
          <span>{t('Add bonus tier')}</span>
        </Button>
      </div>

      {bonuses.length === 0 ? (
        <div className='text-muted-foreground rounded-lg border border-dashed p-6 text-center text-sm'>
          <Gift className='mx-auto mb-2 h-5 w-5 text-amber-600' />
          {t('No recharge bonuses configured. Add a bonus tier to get started.')}
        </div>
      ) : (
        <div className='overflow-hidden rounded-md border'>
          <div className='hidden grid-cols-[1fr_1fr_auto] items-center gap-4 border-b bg-muted/30 px-4 py-2 text-xs font-medium text-muted-foreground sm:grid'>
            <span>{t('Recharge amount')}</span>
            <span>{t('Gift credit')}</span>
            <span className='text-right'>{t('Actions')}</span>
          </div>
          <div className='divide-y'>
            {bonuses.map((bonus) => (
              <div
                key={bonus.amount}
                className='grid grid-cols-[1fr_auto] items-center gap-3 px-4 py-3 sm:grid-cols-[1fr_1fr_auto]'
              >
                <span className='font-mono text-sm'>
                  {formatNumber(bonus.amount, i18n.language)}
                </span>
                <StatusBadge
                  variant='warning'
                  className='w-fit gap-1.5 font-medium'
                  copyable={false}
                >
                  <Gift className='h-3.5 w-3.5' />
                  +${bonus.bonus}
                </StatusBadge>
                <div className='col-span-2 flex justify-end gap-1 sm:col-span-1'>
                  <Button
                    type='button'
                    size='icon-sm'
                    variant='ghost'
                    aria-label={t('Edit bonus for ${{amount}}', {
                      amount: bonus.amount,
                    })}
                    onClick={() => openEdit(bonus)}
                  >
                    <Pencil className='h-4 w-4' />
                  </Button>
                  <Button
                    type='button'
                    size='icon-sm'
                    variant='ghost'
                    aria-label={t('Remove bonus for ${{amount}}', {
                      amount: bonus.amount,
                    })}
                    onClick={() => handleDelete(bonus.amount)}
                  >
                    <Trash2 className='text-destructive h-4 w-4' />
                  </Button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      <AmountBonusDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        editData={editData}
        existingAmounts={bonuses
          .filter((bonus) => bonus.amount !== editData?.amount)
          .map((bonus) => bonus.amount)}
        onSave={handleSave}
      />
    </div>
  )
}
