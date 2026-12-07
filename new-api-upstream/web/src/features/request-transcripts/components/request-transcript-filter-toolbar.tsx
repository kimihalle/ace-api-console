/*
Copyright (C) 2023-2026 QuantumNous

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU Affero General Public License as published by
the Free Software Foundation, either version 3 of the License, or
(at your option) any later version.

This program is distributed in the hope that it will be useful,
but WITHOUT ANY WARRANTY; without even the implied warranty of
MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
GNU Affero General Public License for more details.

You should have received a copy of the GNU Affero General Public License
along with this program. If not, see <https://www.gnu.org/licenses/>.

For commercial licensing, please contact support@quantumnous.com
*/
import { Search } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'

import {
  buildRequestTranscriptFilters,
  createDefaultRequestTranscriptDraftFilters,
  hasInvalidRequestTranscriptDateRange,
} from '../lib/filters'
import type { RequestTranscriptFilters } from '../types'

export function RequestTranscriptFilterToolbar(props: {
  pageSize: number
  onApply: (filters: RequestTranscriptFilters) => void
}) {
  const { t } = useTranslation()
  const [draft, setDraft] = useState(createDefaultRequestTranscriptDraftFilters)
  const invalidDateRange = hasInvalidRequestTranscriptDateRange(draft)

  const handleReset = () => {
    const defaults = createDefaultRequestTranscriptDraftFilters()
    setDraft(defaults)
    props.onApply(buildRequestTranscriptFilters(defaults, props.pageSize))
  }

  const handleSearch = () => {
    props.onApply(buildRequestTranscriptFilters(draft, props.pageSize))
  }

  return (
    <div className='space-y-3'>
      <div className='grid grid-cols-2 gap-2 md:grid-cols-5'>
        <div className='space-y-1'>
          <Label htmlFor='archive-user-id'>{t('User ID')}</Label>
          <Input
            id='archive-user-id'
            type='number'
            min={1}
            step={1}
            value={draft.userId}
            onChange={(event) =>
              setDraft((previous) => ({
                ...previous,
                userId: event.target.value,
              }))
            }
            placeholder={t('Filter by user ID')}
          />
        </div>
        <div className='col-span-2 space-y-1 md:col-span-1'>
          <Label htmlFor='archive-model'>{t('Model')}</Label>
          <Input
            id='archive-model'
            value={draft.modelName}
            onChange={(event) =>
              setDraft((previous) => ({
                ...previous,
                modelName: event.target.value,
              }))
            }
            placeholder={t('Filter by model')}
          />
        </div>
        <div className='space-y-1'>
          <Label htmlFor='archive-status'>{t('Status')}</Label>
          <NativeSelect
            id='archive-status'
            className='w-full'
            value={draft.status}
            onChange={(event) =>
              setDraft((previous) => ({
                ...previous,
                status: event.target.value,
              }))
            }
          >
            <NativeSelectOption value=''>{t('All statuses')}</NativeSelectOption>
            <NativeSelectOption value='completed'>
              {t('completed')}
            </NativeSelectOption>
            <NativeSelectOption value='partial'>{t('partial')}</NativeSelectOption>
            <NativeSelectOption value='error'>{t('error')}</NativeSelectOption>
          </NativeSelect>
        </div>
        <div className='space-y-1'>
          <Label htmlFor='archive-start-date'>{t('Start date')}</Label>
          <Input
            id='archive-start-date'
            type='date'
            lang='zh-CN'
            value={draft.startDate}
            onChange={(event) =>
              setDraft((previous) => ({
                ...previous,
                startDate: event.target.value,
              }))
            }
          />
        </div>
        <div className='space-y-1'>
          <Label htmlFor='archive-end-date'>{t('End date')}</Label>
          <Input
            id='archive-end-date'
            type='date'
            lang='zh-CN'
            value={draft.endDate}
            onChange={(event) =>
              setDraft((previous) => ({
                ...previous,
                endDate: event.target.value,
              }))
            }
          />
        </div>
      </div>
      <div className='flex flex-wrap items-center justify-end gap-2'>
        {invalidDateRange && (
          <p role='alert' className='text-destructive mr-auto text-xs'>
            {t('End time must be after start time')}
          </p>
        )}
        <Button variant='outline' size='sm' onClick={handleReset}>
          {t('Reset')}
        </Button>
        <Button size='sm' onClick={handleSearch} disabled={invalidDateRange}>
          <Search aria-hidden='true' />
          {t('Search')}
        </Button>
      </div>
    </div>
  )
}
