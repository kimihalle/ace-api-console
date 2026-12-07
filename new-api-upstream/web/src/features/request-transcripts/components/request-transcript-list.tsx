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
import type { ColumnDef, PaginationState } from '@tanstack/react-table'
import { Eye, RefreshCw } from 'lucide-react'
import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'

import { DataTablePage, useDataTable } from '@/components/data-table'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { formatTimestampToDate } from '@/lib/format'

import { RequestTranscriptFilterToolbar } from './request-transcript-filter-toolbar'
import type { RequestTranscript, RequestTranscriptFilters } from '../types'

export function RequestTranscriptList(props: {
  items: RequestTranscript[]
  total: number
  filters: RequestTranscriptFilters
  isLoading: boolean
  isFetching: boolean
  isError: boolean
  onFiltersChange: (filters: RequestTranscriptFilters) => void
  onView: (requestId: string) => void
  onRetry: () => void
}) {
  const { t } = useTranslation()
  const onView = props.onView
  const columns = useMemo<ColumnDef<RequestTranscript, unknown>[]>(
    () => [
      {
        accessorKey: 'created_at',
        header: t('Time'),
        cell: ({ row }) => (
          <span className='whitespace-nowrap tabular-nums'>
            {formatTimestampToDate(row.original.created_at)}
          </span>
        ),
      },
      {
        accessorKey: 'request_id',
        header: t('Request ID'),
        cell: ({ row }) => (
          <span className='block max-w-44 truncate font-mono text-xs'>
            {row.original.request_id}
          </span>
        ),
      },
      {
        accessorKey: 'username',
        header: t('User'),
        cell: ({ row }) => (
          <span className='whitespace-nowrap'>
            {row.original.username}{' '}
            <span className='text-muted-foreground'>(ID: {row.original.user_id})</span>
          </span>
        ),
      },
      {
        accessorKey: 'model',
        header: t('Model'),
        cell: ({ row }) => (
          <span className='block max-w-48 truncate'>{row.original.model}</span>
        ),
      },
      {
        accessorKey: 'status',
        header: t('Status'),
        cell: ({ row }) => (
          <Badge variant='outline'>{t(row.original.status)}</Badge>
        ),
      },
      {
        id: 'tokens',
        header: t('Tokens'),
        cell: ({ row }) => (
          <span className='whitespace-nowrap tabular-nums'>
            {row.original.prompt_tokens + row.original.completion_tokens}
          </span>
        ),
      },
      {
        id: 'actions',
        header: t('Actions'),
        enableHiding: false,
        cell: ({ row }) => (
          <Button
            variant='ghost'
            size='sm'
            aria-label={`${t('View')} ${row.original.request_id}`}
            onClick={() => onView(row.original.request_id)}
          >
            <Eye aria-hidden='true' />
            {t('View')}
          </Button>
        ),
      },
    ],
    [onView, t]
  )

  const { table } = useDataTable({
    columns,
    data: props.isError ? [] : props.items,
    getRowId: (record) => record.request_id,
    totalCount: props.isError ? 0 : props.total,
    pagination: {
      pageIndex: props.filters.page - 1,
      pageSize: props.filters.size,
    },
    onPaginationChange: (updater) => {
      if (props.isFetching || props.isError) return
      const current: PaginationState = {
        pageIndex: props.filters.page - 1,
        pageSize: props.filters.size,
      }
      const next = typeof updater === 'function' ? updater(current) : updater
      props.onFiltersChange({
        ...props.filters,
        page: next.pageSize === props.filters.size ? next.pageIndex + 1 : 1,
        size: next.pageSize,
      })
    },
    enableRowSelection: false,
    enableSorting: false,
    manualFiltering: true,
    manualPagination: true,
  })

  return (
    <DataTablePage
      table={table}
      columns={columns}
      isLoading={props.isLoading}
      isFetching={props.isFetching}
      emptyTitle={
        props.isError
          ? t('Failed to load request archive records')
          : t('No request archive records')
      }
      emptyDescription={
        props.isError
          ? t('Please retry the request.')
          : t('Archived requests will appear here when capture is enabled.')
      }
      toolbar={
        <div className='space-y-3'>
          {props.isError && (
            <Alert variant='destructive'>
              <AlertTitle>{t('Failed to load request archive records')}</AlertTitle>
              <AlertDescription className='flex items-center justify-between gap-2'>
                <span>{t('Please retry the request.')}</span>
                <Button variant='outline' size='sm' onClick={props.onRetry}>
                  <RefreshCw aria-hidden='true' />
                  {t('Retry')}
                </Button>
              </AlertDescription>
            </Alert>
          )}
          <RequestTranscriptFilterToolbar
            pageSize={props.filters.size}
            onApply={props.onFiltersChange}
          />
        </div>
      }
      className='h-full min-h-0'
      paginationInFooter
      applyHeaderSize
      getColumnClassName={() => 'py-2'}
      tableClassName='[&_[data-slot=table]]:text-[13px] [&_[data-slot=table]_td]:text-[13px] [&_[data-slot=table]_td_*]:text-[13px] [&_[data-slot=table]_th]:text-[13px] [&_[data-slot=table]_th_*]:text-[13px]'
    />
  )
}
