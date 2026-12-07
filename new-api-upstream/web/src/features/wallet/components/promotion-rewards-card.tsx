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
import { Share2 } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { CopyButton } from '@/components/copy-button'
import { Card, CardContent } from '@/components/ui/card'
import { IconBadge } from '@/components/ui/icon-badge'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import type { SelfPromotion } from '@/features/promotion/types'
import { formatQuota } from '@/lib/format'

interface PromotionRewardsCardProps {
  promotion: SelfPromotion | null
  loading?: boolean
}

export function PromotionRewardsCard({
  promotion,
  loading,
}: PromotionRewardsCardProps) {
  const { t } = useTranslation()
  if (loading) {
    return (
      <div className='grid gap-3 border-t py-4 sm:grid-cols-[minmax(180px,1fr)_minmax(260px,1.2fr)] sm:items-center'>
        <Skeleton className='h-5 w-40' />
        <Skeleton className='h-9 w-full' />
      </div>
    )
  }
  if (!promotion?.enabled) return null

  const url =
    typeof window === 'undefined' || !promotion.code
      ? ''
      : `${window.location.origin}/sign-up?aff=${encodeURIComponent(promotion.code)}`

  return (
    <Card data-card-hover='false' className='py-0'>
      <CardContent className='grid gap-4 p-4 sm:grid-cols-[minmax(200px,1fr)_minmax(280px,1.2fr)] sm:items-center'>
        <div className='flex min-w-0 items-center gap-3'>
          <IconBadge tone='chart-3'>
            <Share2 />
          </IconBadge>
          <div className='min-w-0'>
            <h3 className='text-sm font-semibold'>{t('Invitation rewards')}</h3>
            <p className='text-muted-foreground mt-1 truncate text-xs'>
              {promotion.tier_name || t('Default invitation tier')}
            </p>
          </div>
        </div>

        <div className='grid grid-cols-3 gap-2 text-center'>
          {[
            [t('Invites'), String(promotion.referred_count)],
            [t('First top-ups'), String(promotion.rewarded_count)],
            [t('Gift earned'), formatQuota(promotion.reward_quota)],
          ].map(([label, value]) => (
            <div key={label} className='min-w-0'>
              <div className='text-muted-foreground truncate text-[10px] font-medium uppercase'>
                {label}
              </div>
              <div className='mt-1 truncate text-sm font-semibold tabular-nums'>
                {value}
              </div>
            </div>
          ))}
        </div>

        <div className='flex min-w-0 items-center gap-2 sm:col-span-2'>
          <Input
            aria-label={t('Invitation link')}
            readOnly
            value={promotion.code_enabled ? url : t('Invitation code disabled')}
            className='min-w-0 font-mono text-xs'
          />
          <CopyButton
            value={url}
            variant='outline'
            disabled={!promotion.code_enabled || !url}
            className='size-8 shrink-0'
            tooltip={t('Copy invitation link')}
            aria-label={t('Copy invitation link')}
          />
        </div>
      </CardContent>
    </Card>
  )
}
