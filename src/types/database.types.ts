export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[];

export type UserRole = "super_admin" | "admin" | "employee";
export type PalletStatus = "normal" | "hold" | "ret";

export type ActionType =
  | "pallet_in"
  | "pallet_edit"
  | "pallet_out"
  | "withdraw"
  | "move"
  | "piece_in"
  | "piece_edit"
  | "piece_delete"
  | "company_in"
  | "company_edit"
  | "company_delete"
  | "account_create"
  | "account_edit"
  | "account_permissions"
  | "account_disable"
  | "account_enable"
  | "account_password_reset";

export type ProfileRow = {
  id: string;
  username: string;
  auth_email: string | null;
  full_name: string;
  role: UserRole;
  is_active: boolean;
  permissions: string[];
  last_login_at: string | null;
  created_by: string | null;
  updated_by: string | null;
  created_at: string;
  updated_at: string;
};

export type ProfileDirectoryRow = {
  id: string;
  username: string;
  full_name: string;
  role: UserRole;
};

export type CompanyRow = {
  id: string;
  name: string;
  created_at: string;
  updated_at: string;
}

export type PalletRow = {
  id: string;
  row_code: string;
  position_number: number;
  level_number: number;
  location_code: string;
  company_id: string | null;
  item_name: string;
  batch_code: string | null;
  quantity: number | null;
  carton_packing: number | null;
  has_sticker: boolean;
  status: PalletStatus;
  expiry_date: string | null;
  legacy_key: string | null;
  metadata: Json;
  search_text: string;
  created_at: string;
  updated_at: string;
  created_by: string | null;
  updated_by: string | null;
}

export type PieceRow = {
  id: string;
  company_id: string | null;
  item_name: string;
  batch_code: string | null;
  quantity: number | null;
  storage_location: string | null;
  expiry_date: string | null;
  legacy_key: string | null;
  metadata: Json;
  search_text: string;
  created_at: string;
  updated_at: string;
  created_by: string | null;
  updated_by: string | null;
}

export type StickerEmployeeRow = {
  id: string;
  full_name: string;
  is_active: boolean;
  created_at: string;
  updated_at: string;
};

export type StickerProductionRecordRow = {
  id: string;
  employee_id: string;
  material_name: string;
  batch_code: string;
  quantity: number;
  production_date: string;
  created_by: string | null;
  created_by_name: string | null;
  updated_by: string | null;
  updated_by_name: string | null;
  created_at: string;
  updated_at: string;
};

export type ActivityLogRow = {
  id: string;
  action_type: string;
  item_name: string | null;
  company_id: string | null;
  batch_code: string | null;
  quantity: number | null;
  remaining_quantity: number | null;
  source_location: string | null;
  destination_location: string | null;
  user_id: string | null;
  metadata: Json;
  legacy_key: string | null;
  created_at: string;
}

export type AdminSessionRow = {
  token_hash: string;
  pin_fingerprint: string;
  created_at: string;
  expires_at: string;
};

export type AuthRateLimitRow = {
  scope: string;
  failures: number;
  locked_until: string | null;
  last_failure_at: string | null;
  window_started_at: string | null;
  updated_at: string;
};

type TableDefinition<Row, Insert, Update> = {
  Row: Row;
  Insert: Insert;
  Update: Update;
  Relationships: [];
};

export type Database = {
  public: {
    Tables: {
      admin_sessions: TableDefinition<
        AdminSessionRow,
        {
          token_hash: string;
          pin_fingerprint: string;
          expires_at: string;
          created_at?: string;
        },
        {
          pin_fingerprint?: string;
          expires_at?: string;
        }
      >;
      auth_rate_limit: TableDefinition<
        AuthRateLimitRow,
        {
          scope: string;
          failures?: number;
          locked_until?: string | null;
          last_failure_at?: string | null;
          window_started_at?: string | null;
          updated_at?: string;
        },
        {
          failures?: number;
          locked_until?: string | null;
          last_failure_at?: string | null;
          window_started_at?: string | null;
          updated_at?: string;
        }
      >;
      profiles: TableDefinition<
        ProfileRow,
        {
          id: string;
          username: string;
          auth_email?: string | null;
          full_name?: string;
          role?: UserRole;
          is_active?: boolean;
          permissions?: string[];
          last_login_at?: string | null;
          created_by?: string | null;
          updated_by?: string | null;
          created_at?: string;
          updated_at?: string;
        },
        {
          username?: string;
          auth_email?: string | null;
          full_name?: string;
          role?: UserRole;
          is_active?: boolean;
          permissions?: string[];
          last_login_at?: string | null;
          created_by?: string | null;
          updated_by?: string | null;
          updated_at?: string;
        }
      >;
      companies: TableDefinition<
        CompanyRow,
        {
          id?: string;
          name: string;
          created_at?: string;
          updated_at?: string;
        },
        {
          name?: string;
          updated_at?: string;
        }
      >;
      pallets: TableDefinition<
        PalletRow,
        {
          id?: string;
          row_code: string;
          position_number: number;
          level_number: number;
          company_id?: string | null;
          item_name: string;
          batch_code?: string | null;
          quantity?: number | null;
          carton_packing?: number | null;
          has_sticker?: boolean;
          status?: PalletStatus;
          expiry_date?: string | null;
          legacy_key?: string | null;
          metadata?: Json;
          created_at?: string;
          updated_at?: string;
          created_by?: string | null;
          updated_by?: string | null;
        },
        {
          row_code?: string;
          position_number?: number;
          level_number?: number;
          company_id?: string | null;
          item_name?: string;
          batch_code?: string | null;
          quantity?: number | null;
          carton_packing?: number | null;
          has_sticker?: boolean;
          status?: PalletStatus;
          expiry_date?: string | null;
          legacy_key?: string | null;
          metadata?: Json;
          updated_at?: string;
          updated_by?: string | null;
        }
      >;
      pieces: TableDefinition<
        PieceRow,
        {
          id?: string;
          company_id?: string | null;
          item_name: string;
          batch_code?: string | null;
          quantity?: number | null;
          storage_location?: string | null;
          expiry_date?: string | null;
          legacy_key?: string | null;
          metadata?: Json;
          created_at?: string;
          updated_at?: string;
          created_by?: string | null;
          updated_by?: string | null;
        },
        {
          company_id?: string | null;
          item_name?: string;
          batch_code?: string | null;
          quantity?: number | null;
          storage_location?: string | null;
          expiry_date?: string | null;
          legacy_key?: string | null;
          metadata?: Json;
          updated_at?: string;
          updated_by?: string | null;
        }
      >;
      activity_logs: TableDefinition<
        ActivityLogRow,
        {
          id?: string;
          action_type: string;
          item_name?: string | null;
          company_id?: string | null;
          batch_code?: string | null;
          quantity?: number | null;
          remaining_quantity?: number | null;
          source_location?: string | null;
          destination_location?: string | null;
          user_id?: string | null;
          metadata?: Json;
          legacy_key?: string | null;
          created_at?: string;
        },
        never
      >;
      sticker_employees: TableDefinition<
        StickerEmployeeRow,
        {
          id?: string;
          full_name: string;
          is_active?: boolean;
          created_at?: string;
          updated_at?: string;
        },
        {
          full_name?: string;
          is_active?: boolean;
          updated_at?: string;
        }
      >;
      sticker_production_records: TableDefinition<
        StickerProductionRecordRow,
        {
          id?: string;
          employee_id: string;
          material_name: string;
          batch_code: string;
          quantity: number;
          production_date?: string;
          created_by?: string | null;
          created_by_name?: string | null;
          updated_by?: string | null;
          updated_by_name?: string | null;
          created_at?: string;
          updated_at?: string;
        },
        {
          employee_id?: string;
          material_name?: string;
          batch_code?: string;
          quantity?: number;
          production_date?: string;
          updated_by?: string | null;
          updated_by_name?: string | null;
          updated_at?: string;
        }
      >;
    };
    Views: {
      profile_directory: {
        Row: ProfileDirectoryRow;
        Relationships: [];
      };
      invoice_imports: TableDefinition<
        {
          id: string;
          file_name: string;
          file_hash: string;
          file_size: number;
          mime_type: string | null;
          invoice_number: string | null;
          status: "pending_review" | "approved" | "rejected";
          extraction_method: string | null;
          extraction_warning: string | null;
          uploaded_by_name: string;
          approved_by_name: string | null;
          created_at: string;
          reviewed_at: string | null;
          approved_at: string | null;
          metadata: Json;
        },
        {
          id?: string;
          file_name: string;
          file_hash: string;
          file_size?: number;
          mime_type?: string | null;
          invoice_number?: string | null;
          status?: "pending_review" | "approved" | "rejected";
          extraction_method?: string | null;
          extraction_warning?: string | null;
          uploaded_by_name?: string;
          approved_by_name?: string | null;
          created_at?: string;
          reviewed_at?: string | null;
          approved_at?: string | null;
          metadata?: Json;
        },
        {
          id?: string;
          file_name?: string;
          file_hash?: string;
          file_size?: number;
          mime_type?: string | null;
          invoice_number?: string | null;
          status?: "pending_review" | "approved" | "rejected";
          extraction_method?: string | null;
          extraction_warning?: string | null;
          uploaded_by_name?: string;
          approved_by_name?: string | null;
          created_at?: string;
          reviewed_at?: string | null;
          approved_at?: string | null;
          metadata?: Json;
        }
      >;
      invoice_import_rows: TableDefinition<
        {
          id: string;
          import_id: string;
          line_no: number;
          material_name: string;
          material_name_normalized: string;
          batch_code: string;
          quantity: number;
          source_invoice_number: string | null;
          source_file_name: string | null;
          note: string | null;
          created_at: string;
        },
        {
          id?: string;
          import_id: string;
          line_no?: number;
          material_name: string;
          material_name_normalized: string;
          batch_code: string;
          quantity: number;
          source_invoice_number?: string | null;
          source_file_name?: string | null;
          note?: string | null;
          created_at?: string;
        },
        {
          id?: string;
          import_id?: string;
          line_no?: number;
          material_name?: string;
          material_name_normalized?: string;
          batch_code?: string;
          quantity?: number;
          source_invoice_number?: string | null;
          source_file_name?: string | null;
          note?: string | null;
          created_at?: string;
        }
      >;
    };
    Functions: {
      auth_claim_pin_attempt: {
        Args: { p_scope: string };
        Returns: {
          allowed: boolean;
          retry_after_seconds: number;
          failures: number;
        }[];
      };
      auth_record_pin_failure: {
        Args: { p_scope: string };
        Returns: {
          failures: number;
          retry_after_seconds: number;
          locked_until: string | null;
        }[];
      };
      auth_clear_pin_failures: {
        Args: { p_scope: string };
        Returns: null;
      };
      withdraw_quantity: {
        Args: { p_location: string; p_quantity: number };
        Returns: { remaining: number; cleared: boolean };
      };
      withdraw_multi_item: {
        Args: {
          p_location: string;
          p_item_index: number;
          p_item_name: string;
          p_batch_code: string | null;
          p_expected_quantity: number | null;
          p_quantity: number;
          p_can_delete?: boolean;
        };
        Returns: {
          remaining: number;
          item_remaining: number;
          cleared: boolean;
        };
      };
      move_pallet: {
        Args: {
          p_source: string;
          p_row: string;
          p_position: number;
          p_level: number;
        };
        Returns: { destination: string };
      };
      move_pallet_atomic: {
        Args: {
          p_source: string;
          p_row: string;
          p_position: number;
          p_level: number;
          p_item_index?: number | null;
          p_item_name?: string | null;
          p_batch_code?: string | null;
          p_expected_quantity?: number | null;
          p_replace_occupied?: boolean;
          p_actor_name?: string | null;
        };
        Returns: { destination: string };
      };
      dashboard_stats: {
        Args: Record<string, never>;
        Returns: {
          occupied: number;
          empty: number;
          pallets_count: number;
          materials_count: number;
          pieces_count: number;
          pallets_quantity: number;
          pieces_quantity: number;
          total_quantity: number;
          hold_count: number;
          ret_count: number;
          expiring_count: number;
          expired_count: number;
        };
      };
      get_company_usage: {
        Args: Record<string, never>;
        Returns: {
          company_id: string;
          pallets_count: number;
          pieces_count: number;
          total_quantity: number;
        }[];
      };
      get_companies_usage: {
        Args: Record<string, never>;
        Returns: {
          rows: {
            id: string;
            name: string;
            created_at: string;
            updated_at: string;
            pallets_count: number;
            pieces_count: number;
            materials_count: number;
            pallets_quantity: number;
            pieces_quantity: number;
            total_quantity: number;
          }[];
          totals: {
            companies: number;
            pallets: number;
            pieces: number;
            pallets_quantity: number;
            pieces_quantity: number;
            total_quantity: number;
            unassigned_pallets: number;
            unassigned_pieces: number;
          };
        };
      };
      is_admin: {
        Args: Record<string, never>;
        Returns: boolean;
      };
      is_super_admin: {
        Args: Record<string, never>;
        Returns: boolean;
      };
      is_active_user: {
        Args: Record<string, never>;
        Returns: boolean;
      };
      is_admin_account: {
        Args: Record<string, never>;
        Returns: boolean;
      };
      can_access_accounts: {
        Args: Record<string, never>;
        Returns: boolean;
      };
      has_permission: {
        Args: { p_permission: string };
        Returns: boolean;
      };
      has_any_permission: {
        Args: { p_permissions: string[] };
        Returns: boolean;
      };
      commit_invoice_import: {
        Args: {
          p_file_name: string;
          p_file_hash: string;
          p_file_size: number;
          p_mime_type: string | null;
          p_invoice_number: string | null;
          p_extraction_method: string | null;
          p_extraction_warning: string | null;
          p_actor_name: string;
          p_rows: Json;
        };
        Returns: Json;
      };
    };
    Enums: {
      user_role: UserRole;
      pallet_status: PalletStatus;
    };
    CompositeTypes: Record<string, never>;
  };
}

export type Tables<T extends keyof Database["public"]["Tables"]> =
  Database["public"]["Tables"][T]["Row"];
export type TablesInsert<T extends keyof Database["public"]["Tables"]> =
  Database["public"]["Tables"][T]["Insert"];
export type TablesUpdate<T extends keyof Database["public"]["Tables"]> =
  Database["public"]["Tables"][T]["Update"];
