/* Field schema — drives every generated form (entities, feature settings, org settings). */
import type { TableName } from '@/data/types'

export type FieldType =
  | 'text' | 'textarea' | 'number' | 'money' | 'percent' | 'date' | 'datetime' | 'time'
  | 'select' | 'multiselect' | 'tags' | 'toggle' | 'ref' | 'phone' | 'email' | 'color' | 'teeth' | 'image'

export interface Option { value: string; label: string; color?: string }

export interface FieldDef {
  key: string
  label: string
  type: FieldType
  required?: boolean
  placeholder?: string
  help?: string
  options?: Option[]
  min?: number
  max?: number
  step?: number
  default?: unknown
  /** 1 = half width, 2 = full width (form grid is 2 columns) */
  span?: 1 | 2
  /** create: offer "+ Add new" in the dropdown, inserting { [create.column]: typed name, ...create.extra } */
  ref?: { table: TableName; label: string | ((row: Record<string, unknown>) => string); filter?: Record<string, unknown>; create?: { column: string; noun: string; extra?: Record<string, unknown> } }
  showIf?: (values: Record<string, unknown>) => boolean
  readOnly?: boolean
}

export const opts = (...values: (string | [string, string] | [string, string, string])[]): Option[] =>
  values.map((v) => (Array.isArray(v) ? { value: v[0], label: v[1], color: v[2] } : { value: v, label: v.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()) }))
