import type { ReactNode } from 'react'
import type { FieldDef } from '@/config/fields'
import type { Filter } from '@/data/provider'
import type { TableName } from '@/data/types'

export interface ColumnDef<T = Record<string, unknown>> {
  key: string
  label: string
  render?: (row: T, ctx: { refs: Record<string, Record<string, Record<string, unknown>>>; cfg: <V = unknown>(feature: string, field: string) => V | undefined }) => ReactNode
  align?: 'left' | 'right' | 'center'
  className?: string
  /** hide on small screens (mobile shows a compact card) */
  mobile?: 'title' | 'subtitle' | 'meta' | 'hide'
  /** clicking the header sorts by this column (must be a real database column) */
  sortable?: boolean
}

export interface EntityDef<T = Record<string, unknown>> {
  table: TableName
  title: string
  singular: string
  subtitle?: string
  icon?: ReactNode
  permission?: string
  feature?: string
  scope?: 'org' | 'clinic'
  searchColumns: string[]
  columns: ColumnDef<T>[]
  fields: FieldDef[]
  defaults?: (ctx: { clinicId: string; orgId: string; userId?: string }) => Record<string, unknown>
  order?: { column: string; ascending?: boolean }[]
  quickFilters?: { label: string; filters: Filter[]; /** keep showing these rows whatever the date range is (e.g. unpaid / open items) */ ignorePeriod?: boolean }[]
  /** date column the Day / Week / Month / Quarter / Year picker filters on (defaults to the current month) */
  periodField?: string
  /** numeric column whose total is shown in the page subtitle */
  sumField?: string
  /** tables whose rows should be loaded to resolve ref columns: { key: table } */
  refs?: Partial<Record<string, TableName>>
  beforeSave?: (values: Record<string, unknown>) => Record<string, unknown>
  emptyBody?: string
  deletable?: boolean
}
