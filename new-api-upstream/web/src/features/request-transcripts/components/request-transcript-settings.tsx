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
import { RefreshCw } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'

import type { RequestTranscriptConfig } from '../types'

export function RequestTranscriptSettings(props: {
  config: RequestTranscriptConfig
  isLoading: boolean
  isError: boolean
  isSaving: boolean
  onChange: (config: RequestTranscriptConfig) => void
  onSave: () => void
  onRetry: () => void
}) {
  const { t } = useTranslation()
  const invalidRetention =
    !Number.isInteger(props.config.retention_days) ||
    props.config.retention_days < 1 ||
    props.config.retention_days > 365

  return (
    <section className='shrink-0 rounded-lg border px-4 py-3'>
      <div className='flex flex-col justify-between gap-3 sm:flex-row sm:items-center'>
        <div className='min-w-0'>
          <h3 className='text-sm font-semibold'>{t('Capture settings')}</h3>
          <p className='text-muted-foreground mt-1 max-w-3xl text-xs leading-relaxed'>
            {t('When enabled, request messages and model output are stored for administrator review. Records are deleted after the configured retention period.')}
          </p>
        </div>
        <div className='flex shrink-0 items-center gap-2'>
          <span className='text-sm font-medium'>
            {props.config.enabled ? t('Enabled') : t('Disabled')}
          </span>
          <Switch
            aria-label={t('Enable request archiving')}
            checked={props.config.enabled}
            onCheckedChange={(enabled) =>
              props.onChange({ ...props.config, enabled })
            }
            disabled={props.isLoading || props.isError}
          />
        </div>
      </div>
      <div className='mt-3 flex flex-wrap items-end gap-3 border-t pt-3'>
        <div className='w-36 space-y-1'>
          <Label htmlFor='archive-retention'>
            {t('Retention period (days)')}
          </Label>
          <Input
            id='archive-retention'
            type='number'
            min={1}
            max={365}
            step={1}
            value={props.config.retention_days}
            onChange={(event) =>
              props.onChange({
                ...props.config,
                retention_days: Number(event.target.value),
              })
            }
            disabled={props.isLoading || props.isError}
            aria-invalid={invalidRetention}
          />
        </div>
        <p className='text-muted-foreground flex-1 pb-1 text-xs'>
          {t('Allowed range: 1–365 days. The default is 30 days.')}
        </p>
        <Button
          size='sm'
          onClick={props.onSave}
          disabled={
            invalidRetention ||
            props.isLoading ||
            props.isError ||
            props.isSaving
          }
        >
          {props.isSaving ? t('Saving…') : t('Save settings')}
        </Button>
      </div>
      {props.isError && (
        <Alert variant='destructive' className='mt-3'>
          <AlertTitle>{t('Failed to load request archive settings')}</AlertTitle>
          <AlertDescription className='flex items-center justify-between gap-2'>
            <span>{t('Please retry the request.')}</span>
            <Button variant='outline' size='sm' onClick={props.onRetry}>
              <RefreshCw aria-hidden='true' />
              {t('Retry')}
            </Button>
          </AlertDescription>
        </Alert>
      )}
    </section>
  )
}
