export type DatasetRecord = {
  id: string
  created_at?: string
  updated_at?: string
  filename: string
  storage_bucket: string
  storage_path: string
  row_count: number | null
  column_count: number | null
  columns: Array<{ name: string }> | null
  target_column: string | null
  dataset_hash: string | null
  status: string
}

export type UploadDatasetResponse =
  | {
      ok: true
      dataset: DatasetRecord
      preview: {
        columns: string[]
        rows: Array<Record<string, unknown>>
      }
    }
  | {
      ok: false
      error: string
    }

