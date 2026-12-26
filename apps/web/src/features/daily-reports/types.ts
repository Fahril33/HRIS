export interface DailyReportSettingsData {
  backdate_enabled: boolean;
  min_allowed_date: string;
  max_allowed_date: string;
}

export interface DailyReportItemDTO {
  id: string;
  sort_order: number;
  description: string;
  photo_key: string;
  photo_url: string | null;
  activity_time: string | null;
  created_at: string;
}

export interface DailyReportDTO {
  id: string;
  report_date: string;
  status: 'DRAFT' | 'SUBMITTED' | string;
  summary: string | null;
  submitted_at: string | null;
  created_at: string;
  updated_at: string;
  user_id: string;
  employee_name: string;
  employee_code: string | null;
  satker_id: string | null;
  satker_name: string | null;
  item_count: number;
  items?: DailyReportItemDTO[];
}
