export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[];

export type UserRole = "admin" | "employee";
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
  | "company_delete";

export type ProfileRow = {
  id: string;
  full_name: string;
  role: UserRole;
  created_at: string;
  updated_at: string;
}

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
  gtin: string | null;
  quantity: number | null;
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
  gtin: string | null;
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

type TableDefinition<Row, Insert, Update> = {
  Row: Row;
  Insert: Insert;
  Update: Update;
  Relationships: [];
};

export type Database = {
  public: {
    Tables: {
      profiles: TableDefinition<
        ProfileRow,
        {
          id: string;
          full_name?: string;
          role?: UserRole;
          created_at?: string;
          updated_at?: string;
        },
        {
          full_name?: string;
          role?: UserRole;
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
          gtin?: string | null;
          quantity?: number | null;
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
          gtin?: string | null;
          quantity?: number | null;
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
          gtin?: string | null;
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
          gtin?: string | null;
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
    };
    Views: Record<string, never>;
    Functions: {
      withdraw_quantity: {
        Args: { p_location: string; p_quantity: number };
        Returns: { remaining: number; cleared: boolean };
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
      is_admin: {
        Args: Record<string, never>;
        Returns: boolean;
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
