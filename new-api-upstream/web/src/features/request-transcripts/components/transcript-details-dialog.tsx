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
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { RefreshCw, ShieldAlert } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { Button } from '@/components/ui/button'
import { Dialog } from '@/components/dialog'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Skeleton } from '@/components/ui/skeleton'
import { getRequestTranscript } from '@/features/request-transcripts/api'
import { formatTimestampToDate } from '@/lib/format'

import type { RequestTranscriptDetail } from '../types'

export function TranscriptDetailsDialog(props: {
  open: boolean
  requestId: string | null
  onOpenChange: (open: boolean) => void
}) {
  const { t } = useTranslation()
  const queryClient = useQueryClient()
  const queryKey = ['request-transcripts', 'detail', props.requestId]
  const detailQuery = useQuery({
    queryKey,
    enabled: props.open && Boolean(props.requestId),
    queryFn: () => getRequestTranscript(props.requestId ?? ''),
    gcTime: 0,
    staleTime: 0,
    retry: false,
  })

  const closeDetails = (open: boolean) => {
    props.onOpenChange(open)
    if (!open && props.requestId) {
      void queryClient.cancelQueries({ queryKey })
      queryClient.removeQueries({ queryKey })
    }
  }

  return (
    <Dialog
      open={props.open}
      onOpenChange={closeDetails}
      title={t('Request details')}
      description={props.requestId ?? undefined}
      contentClassName='sm:max-w-4xl'
      contentHeight='min(72dvh, 900px)'
      bodyClassName='space-y-5'
    >
      {detailQuery.isPending && (
        <div className='space-y-3' aria-label={t('Loading')}>
          <Skeleton className='h-16 w-full' />
          <Skeleton className='h-32 w-full' />
        </div>
      )}
      {detailQuery.isError && (
        <Alert variant='destructive'>
          <AlertTitle>{t('Failed to load request archive details')}</AlertTitle>
          <AlertDescription className='flex items-center justify-between gap-2'>
            <span>{t('Please retry the request.')}</span>
            <Button
              variant='outline'
              size='sm'
              onClick={() => void detailQuery.refetch()}
            >
              <RefreshCw aria-hidden='true' />
              {t('Retry')}
            </Button>
          </AlertDescription>
        </Alert>
      )}
      {detailQuery.data && <TranscriptDetail detail={detailQuery.data} />}
    </Dialog>
  )
}

export function TranscriptDetail(props: { detail: RequestTranscriptDetail }) {
  const { t } = useTranslation()
  const detail = props.detail
  const summary = detail.reasoning_summary?.trim()
  const messageOccurrences = new Map<string, number>()
  const inputMessages = detail.input.map((message) => {
    const identity = JSON.stringify([message.role, message.content])
    const occurrence = messageOccurrences.get(identity) ?? 0
    messageOccurrences.set(identity, occurrence + 1)
    return { ...message, key: `${identity}-${occurrence}` }
  })

  return (
    <div className='space-y-5'>
      <dl className='grid grid-cols-2 gap-x-5 gap-y-3 rounded-lg border px-4 py-3 text-sm sm:grid-cols-4'>
        <div>
          <dt className='text-muted-foreground'>{t('User')}</dt>
          <dd className='mt-1 break-all font-medium'>
            {detail.username}{' '}
            <span className='text-muted-foreground'>(ID: {detail.user_id})</span>
          </dd>
        </div>
        <div>
          <dt className='text-muted-foreground'>{t('Model')}</dt>
          <dd className='mt-1 break-all font-medium'>{detail.model}</dd>
        </div>
        <div>
          <dt className='text-muted-foreground'>{t('Time')}</dt>
          <dd className='mt-1 font-medium tabular-nums'>
            {formatTimestampToDate(detail.created_at)}
          </dd>
        </div>
        <div>
          <dt className='text-muted-foreground'>{t('Status')}</dt>
          <dd className='mt-1 font-medium tabular-nums'>{t(detail.status)}</dd>
        </div>
      </dl>

      {detail.truncated && (
        <Alert>
          <ShieldAlert aria-hidden='true' />
          <AlertTitle>{t('This archived request is incomplete')}</AlertTitle>
          <AlertDescription>
            {t('The stored transcript was truncated by the configured size limit.')}
          </AlertDescription>
        </Alert>
      )}

      <section className='space-y-2'>
        <h3 className='text-sm font-semibold'>
          {t('Input messages')}{' '}
          <span className='text-muted-foreground font-normal'>
            ({detail.usage.input_tokens} {t('input tokens')})
          </span>
        </h3>
        {inputMessages.length === 0 ? (
          <p className='text-muted-foreground text-sm'>
            {t('No input messages were archived.')}
          </p>
        ) : (
          <ol className='space-y-2'>
            {inputMessages.map((message) => (
              <li key={message.key} className='overflow-hidden rounded-lg border'>
                <div className='bg-muted/50 border-b px-3 py-1.5 text-xs font-semibold uppercase tracking-wide'>
                  {message.role}
                </div>
                <pre className='max-h-72 overflow-auto whitespace-pre-wrap break-words px-3 py-2.5 font-sans text-sm'>
                  {message.content}
                </pre>
              </li>
            ))}
          </ol>
        )}
      </section>

      <section className='space-y-2'>
        <h3 className='text-sm font-semibold'>
          {t('Output')}{' '}
          <span className='text-muted-foreground font-normal'>
            ({detail.usage.output_tokens} {t('output tokens')})
          </span>
        </h3>
        <pre className='max-h-96 overflow-auto rounded-lg border bg-muted/20 px-3 py-2.5 whitespace-pre-wrap break-words font-sans text-sm'>
          {detail.output || t('No output was recorded.')}
        </pre>
      </section>

      {summary && (
        <section className='space-y-2'>
          <h3 className='text-sm font-semibold'>
            {t('Upstream-visible reasoning summary')}
          </h3>
          <pre className='max-h-64 overflow-auto rounded-lg border bg-muted/20 px-3 py-2.5 whitespace-pre-wrap break-words font-sans text-sm'>
            {summary}
          </pre>
        </section>
      )}

      <div className='flex flex-wrap gap-2 text-xs'>
        <Badge variant='outline'>
          {detail.is_stream ? t('Streaming') : t('Non-streaming')}
        </Badge>
        <Badge variant='outline'>
          {t('Total tokens')}:{' '}
          {detail.usage.input_tokens + detail.usage.output_tokens}
        </Badge>
      </div>
    </div>
  )
}
