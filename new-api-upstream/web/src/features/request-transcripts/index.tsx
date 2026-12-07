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
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import dayjs from 'dayjs'
import { Download, RefreshCw, Trash2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import { ConfirmDialog } from '@/components/confirm-dialog'
import { SectionPageLayout } from '@/components/layout'
import { Button } from '@/components/ui/button'
import {
  cleanExpiredRequestTranscripts,
  exportRequestTranscripts,
  getRequestTranscriptConfig,
  getRequestTranscripts,
  updateRequestTranscriptConfig,
} from '@/features/request-transcripts/api'
import { RequestTranscriptList } from '@/features/request-transcripts/components/request-transcript-list'
import { TranscriptDetailsDialog } from '@/features/request-transcripts/components/transcript-details-dialog'
import { RequestTranscriptSettings } from '@/features/request-transcripts/components/request-transcript-settings'
import {
  areRequestTranscriptFiltersEqual,
  buildRequestTranscriptFilters,
  createDefaultRequestTranscriptDraftFilters,
} from '@/features/request-transcripts/lib/filters'

import type {
  RequestTranscriptConfig,
  RequestTranscriptFilters,
} from './types'

const PAGE_SIZE = 20

function toExportFilters(
  filters: RequestTranscriptFilters
): Omit<RequestTranscriptFilters, 'page' | 'size'> {
  return {
    user_id: filters.user_id,
    model_name: filters.model_name,
    status: filters.status,
    start_timestamp: filters.start_timestamp,
    end_timestamp: filters.end_timestamp,
  }
}

export function RequestTranscripts() {
  const { t } = useTranslation()
  const queryClient = useQueryClient()
  const [configDraft, setConfigDraft] = useState<RequestTranscriptConfig>({
    enabled: false,
    retention_days: 30,
  })
  const [filters, setFilters] = useState<RequestTranscriptFilters>(() =>
    buildRequestTranscriptFilters(
      createDefaultRequestTranscriptDraftFilters(),
      PAGE_SIZE
    )
  )
  const [selectedRequestId, setSelectedRequestId] = useState<string | null>(null)
  const [cleanupDialogOpen, setCleanupDialogOpen] = useState(false)
  const [exporting, setExporting] = useState(false)

  const configQuery = useQuery({
    queryKey: ['request-transcripts', 'config'],
    queryFn: getRequestTranscriptConfig,
    retry: false,
  })
  useEffect(() => {
    if (configQuery.data) setConfigDraft(configQuery.data)
  }, [configQuery.data])

  const transcriptsQuery = useQuery({
    queryKey: ['request-transcripts', 'list', filters],
    queryFn: () => getRequestTranscripts(filters),
    retry: false,
    refetchInterval: 15_000,
    refetchIntervalInBackground: false,
  })

  const applyFilters = (nextFilters: RequestTranscriptFilters) => {
    const unchanged = areRequestTranscriptFiltersEqual(filters, nextFilters)
    setFilters(nextFilters)
    if (unchanged) void transcriptsQuery.refetch()
  }

  const updateConfig = useMutation({
    mutationFn: updateRequestTranscriptConfig,
    onSuccess: (config) => {
      setConfigDraft(config)
      queryClient.setQueryData(['request-transcripts', 'config'], config)
      toast.success(t('Request archive settings saved'))
    },
    onError: (error: Error) => toast.error(error.message),
  })

  const cleanExpired = useMutation({
    mutationFn: cleanExpiredRequestTranscripts,
    onSuccess: async (result) => {
      setCleanupDialogOpen(false)
      await queryClient.invalidateQueries({
        queryKey: ['request-transcripts', 'list'],
      })
      toast.success(
        t('Expired request records deleted: {{count}}', {
          count: result.deleted_count,
        })
      )
    },
    onError: (error: Error) => toast.error(error.message),
  })

  const handleExport = async () => {
    setExporting(true)
    try {
      const blob = await exportRequestTranscripts(toExportFilters(filters))
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = `request-archive-${dayjs().format('YYYYMMDD-HHmmss')}.jsonl`
      document.body.append(link)
      link.click()
      link.remove()
      window.setTimeout(() => URL.revokeObjectURL(url), 1000)
      toast.success(t('Request archive exported'))
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : t('Failed to export request archive')
      )
    } finally {
      setExporting(false)
    }
  }

  return (
    <>
      <SectionPageLayout fixedContent>
        <SectionPageLayout.Title>{t('Request Archive')}</SectionPageLayout.Title>
        <SectionPageLayout.Actions>
          <Button
            variant='outline'
            size='sm'
            onClick={() => void transcriptsQuery.refetch()}
            disabled={transcriptsQuery.isFetching}
          >
            <RefreshCw
              aria-hidden='true'
              className={transcriptsQuery.isFetching ? 'animate-spin' : undefined}
            />
            {t('Refresh')}
          </Button>
          <Button
            variant='outline'
            size='sm'
            onClick={() => void handleExport()}
            disabled={exporting}
          >
            <Download aria-hidden='true' />
            {exporting ? t('Exporting…') : t('Export JSONL')}
          </Button>
          <Button
            variant='outline'
            size='sm'
            onClick={() => setCleanupDialogOpen(true)}
            disabled={cleanExpired.isPending}
          >
            <Trash2 aria-hidden='true' />
            {t('Clean expired')}
          </Button>
        </SectionPageLayout.Actions>
        <SectionPageLayout.Content>
          <div className='flex h-full min-h-0 flex-col gap-3 overflow-y-auto'>
            <RequestTranscriptSettings
              config={configDraft}
              isLoading={configQuery.isPending}
              isError={configQuery.isError}
              isSaving={updateConfig.isPending}
              onChange={setConfigDraft}
              onSave={() => updateConfig.mutate(configDraft)}
              onRetry={() => void configQuery.refetch()}
            />
            <div className='min-h-0 flex-1'>
              <RequestTranscriptList
                items={transcriptsQuery.data?.items ?? []}
                total={transcriptsQuery.data?.total ?? 0}
                filters={filters}
                isLoading={transcriptsQuery.isPending}
                isFetching={transcriptsQuery.isFetching}
                isError={transcriptsQuery.isError}
                onFiltersChange={applyFilters}
                onView={setSelectedRequestId}
                onRetry={() => void transcriptsQuery.refetch()}
              />
            </div>
          </div>
        </SectionPageLayout.Content>
      </SectionPageLayout>

      <TranscriptDetailsDialog
        open={selectedRequestId !== null}
        requestId={selectedRequestId}
        onOpenChange={(open) => {
          if (!open) setSelectedRequestId(null)
        }}
      />
      <ConfirmDialog
        open={cleanupDialogOpen}
        onOpenChange={setCleanupDialogOpen}
        title={t('Clean expired request records?')}
        desc={t('This permanently deletes request records older than the configured retention period.')}
        destructive
        isLoading={cleanExpired.isPending}
        confirmText={cleanExpired.isPending ? t('Cleaning…') : t('Clean records')}
        handleConfirm={() => cleanExpired.mutate()}
      />
    </>
  )
}
