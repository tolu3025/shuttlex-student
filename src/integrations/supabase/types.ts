export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "17.1"
  }
  public: {
    Tables: {
      bank_accounts: {
        Row: {
          account_name: string
          account_number: string
          bank_code: string
          bank_name: string
          created_at: string
          id: string
          rider_id: string
          verified_at: string
        }
        Insert: {
          account_name: string
          account_number: string
          bank_code: string
          bank_name: string
          created_at?: string
          id?: string
          rider_id: string
          verified_at: string
        }
        Update: {
          account_name?: string
          account_number?: string
          bank_code?: string
          bank_name?: string
          created_at?: string
          id?: string
          rider_id?: string
          verified_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "bank_accounts_rider_id_fkey"
            columns: ["rider_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      earnings_ledger: {
        Row: {
          amount_kobo: number
          created_at: string
          id: string
          ride_id: string
          rider_id: string
          settled: boolean
        }
        Insert: {
          amount_kobo: number
          created_at?: string
          id?: string
          ride_id: string
          rider_id: string
          settled?: boolean
        }
        Update: {
          amount_kobo?: number
          created_at?: string
          id?: string
          ride_id?: string
          rider_id?: string
          settled?: boolean
        }
        Relationships: [
          {
            foreignKeyName: "earnings_ledger_ride_id_fkey"
            columns: ["ride_id"]
            isOneToOne: true
            referencedRelation: "rides"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "earnings_ledger_rider_id_fkey"
            columns: ["rider_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      payments: {
        Row: {
          amount_kobo: number
          confirmed_at: string | null
          created_at: string
          currency: string
          id: string
          provider_reference: string | null
          ride_id: string
          status: string
        }
        Insert: {
          amount_kobo: number
          confirmed_at?: string | null
          created_at?: string
          currency?: string
          id?: string
          provider_reference?: string | null
          ride_id: string
          status: string
        }
        Update: {
          amount_kobo?: number
          confirmed_at?: string | null
          created_at?: string
          currency?: string
          id?: string
          provider_reference?: string | null
          ride_id?: string
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "payments_ride_id_fkey"
            columns: ["ride_id"]
            isOneToOne: false
            referencedRelation: "rides"
            referencedColumns: ["id"]
          },
        ]
      }
      profiles: {
        Row: {
          avatar_path: string | null
          campus: string
          created_at: string
          full_name: string
          id: string
          status: string
          updated_at: string
          vehicle_details: string | null
          vehicle_type: string | null
        }
        Insert: {
          avatar_path?: string | null
          campus?: string
          created_at?: string
          full_name?: string
          id: string
          status?: string
          updated_at?: string
          vehicle_details?: string | null
          vehicle_type?: string | null
        }
        Update: {
          avatar_path?: string | null
          campus?: string
          created_at?: string
          full_name?: string
          id?: string
          status?: string
          updated_at?: string
          vehicle_details?: string | null
          vehicle_type?: string | null
        }
        Relationships: []
      }
      push_subscriptions: {
        Row: {
          active: boolean
          device_id: string
          id: string
          rider_id: string
          token: string
          updated_at: string
        }
        Insert: {
          active?: boolean
          device_id: string
          id?: string
          rider_id: string
          token: string
          updated_at?: string
        }
        Update: {
          active?: boolean
          device_id?: string
          id?: string
          rider_id?: string
          token?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "push_subscriptions_rider_id_fkey"
            columns: ["rider_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      ride_events: {
        Row: {
          created_at: string
          event: string
          id: string
          latitude: number | null
          longitude: number | null
          ride_id: string
          rider_id: string
        }
        Insert: {
          created_at?: string
          event: string
          id?: string
          latitude?: number | null
          longitude?: number | null
          ride_id: string
          rider_id: string
        }
        Update: {
          created_at?: string
          event?: string
          id?: string
          latitude?: number | null
          longitude?: number | null
          ride_id?: string
          rider_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "ride_events_ride_id_fkey"
            columns: ["ride_id"]
            isOneToOne: false
            referencedRelation: "rides"
            referencedColumns: ["id"]
          },
        ]
      }
      ride_offers: {
        Row: {
          created_at: string
          destination: string
          distance_meters: number | null
          duration_seconds: number | null
          expires_at: string
          fare_kobo: number
          id: string
          pickup: string
          pickup_distance_meters: number | null
          response: string
          ride_id: string
          rider_id: string
          student_name: string | null
        }
        Insert: {
          created_at?: string
          destination: string
          distance_meters?: number | null
          duration_seconds?: number | null
          expires_at: string
          fare_kobo: number
          id?: string
          pickup: string
          pickup_distance_meters?: number | null
          response?: string
          ride_id: string
          rider_id: string
          student_name?: string | null
        }
        Update: {
          created_at?: string
          destination?: string
          distance_meters?: number | null
          duration_seconds?: number | null
          expires_at?: string
          fare_kobo?: number
          id?: string
          pickup?: string
          pickup_distance_meters?: number | null
          response?: string
          ride_id?: string
          rider_id?: string
          student_name?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "ride_offers_ride_id_fkey"
            columns: ["ride_id"]
            isOneToOne: false
            referencedRelation: "rides"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ride_offers_rider_id_fkey"
            columns: ["rider_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      rider_private: {
        Row: {
          created_at: string
          document_path: string | null
          email: string | null
          emergency_name: string | null
          emergency_phone: string | null
          nin: string | null
          phone: string
          rider_id: string
          updated_at: string
        }
        Insert: {
          created_at?: string
          document_path?: string | null
          email?: string | null
          emergency_name?: string | null
          emergency_phone?: string | null
          nin?: string | null
          phone: string
          rider_id: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          document_path?: string | null
          email?: string | null
          emergency_name?: string | null
          emergency_phone?: string | null
          nin?: string | null
          phone?: string
          rider_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "rider_private_rider_id_fkey"
            columns: ["rider_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      rider_sessions: {
        Row: {
          accuracy: number | null
          created_at: string
          device_id: string
          expires_at: string
          gps_ok: boolean
          id: string
          last_heartbeat: string
          latitude: number | null
          longitude: number | null
          online: boolean
          push_ok: boolean
          rider_id: string
          updated_at: string
        }
        Insert: {
          accuracy?: number | null
          created_at?: string
          device_id: string
          expires_at?: string
          gps_ok?: boolean
          id?: string
          last_heartbeat?: string
          latitude?: number | null
          longitude?: number | null
          online?: boolean
          push_ok?: boolean
          rider_id: string
          updated_at?: string
        }
        Update: {
          accuracy?: number | null
          created_at?: string
          device_id?: string
          expires_at?: string
          gps_ok?: boolean
          id?: string
          last_heartbeat?: string
          latitude?: number | null
          longitude?: number | null
          online?: boolean
          push_ok?: boolean
          rider_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "rider_sessions_rider_id_fkey"
            columns: ["rider_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      rides: {
        Row: {
          completed_at: string | null
          created_at: string
          currency: string
          destination: string
          destination_geofence_meters: number | null
          destination_lat: number
          destination_lng: number
          distance_meters: number | null
          duration_seconds: number | null
          fare_kobo: number
          id: string
          payment_status: string
          pickup: string
          pickup_geofence_meters: number | null
          pickup_lat: number
          pickup_lng: number
          pin_verified: boolean
          rider_id: string | null
          started_at: string | null
          status: string
          student_id: string
          student_name: string | null
          student_phone: string | null
          updated_at: string
        }
        Insert: {
          completed_at?: string | null
          created_at?: string
          currency?: string
          destination: string
          destination_geofence_meters?: number | null
          destination_lat: number
          destination_lng: number
          distance_meters?: number | null
          duration_seconds?: number | null
          fare_kobo: number
          id?: string
          payment_status?: string
          pickup: string
          pickup_geofence_meters?: number | null
          pickup_lat: number
          pickup_lng: number
          pin_verified?: boolean
          rider_id?: string | null
          started_at?: string | null
          status?: string
          student_id: string
          student_name?: string | null
          student_phone?: string | null
          updated_at?: string
        }
        Update: {
          completed_at?: string | null
          created_at?: string
          currency?: string
          destination?: string
          destination_geofence_meters?: number | null
          destination_lat?: number
          destination_lng?: number
          distance_meters?: number | null
          duration_seconds?: number | null
          fare_kobo?: number
          id?: string
          payment_status?: string
          pickup?: string
          pickup_geofence_meters?: number | null
          pickup_lat?: number
          pickup_lng?: number
          pin_verified?: boolean
          rider_id?: string | null
          started_at?: string | null
          status?: string
          student_id?: string
          student_name?: string | null
          student_phone?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "rides_rider_id_fkey"
            columns: ["rider_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      support_reports: {
        Row: {
          created_at: string
          id: string
          kind: string
          latitude: number | null
          longitude: number | null
          message: string
          ride_id: string | null
          rider_id: string
          status: string
        }
        Insert: {
          created_at?: string
          id?: string
          kind: string
          latitude?: number | null
          longitude?: number | null
          message: string
          ride_id?: string | null
          rider_id: string
          status?: string
        }
        Update: {
          created_at?: string
          id?: string
          kind?: string
          latitude?: number | null
          longitude?: number | null
          message?: string
          ride_id?: string | null
          rider_id?: string
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "support_reports_ride_id_fkey"
            columns: ["ride_id"]
            isOneToOne: false
            referencedRelation: "rides"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "support_reports_rider_id_fkey"
            columns: ["rider_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      trip_pins: {
        Row: {
          attempts: number
          expires_at: string
          pin_hash: string
          ride_id: string
          verified_at: string | null
        }
        Insert: {
          attempts?: number
          expires_at: string
          pin_hash: string
          ride_id: string
          verified_at?: string | null
        }
        Update: {
          attempts?: number
          expires_at?: string
          pin_hash?: string
          ride_id?: string
          verified_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "trip_pins_ride_id_fkey"
            columns: ["ride_id"]
            isOneToOne: true
            referencedRelation: "rides"
            referencedColumns: ["id"]
          },
        ]
      }
      user_roles: {
        Row: {
          id: string
          role: string
          user_id: string
        }
        Insert: {
          id?: string
          role: string
          user_id: string
        }
        Update: {
          id?: string
          role?: string
          user_id?: string
        }
        Relationships: []
      }
      withdrawals: {
        Row: {
          amount_kobo: number
          bank_account_id: string
          created_at: string
          id: string
          provider_reference: string | null
          rider_id: string
          status: string
          updated_at: string
        }
        Insert: {
          amount_kobo: number
          bank_account_id: string
          created_at?: string
          id?: string
          provider_reference?: string | null
          rider_id: string
          status?: string
          updated_at?: string
        }
        Update: {
          amount_kobo?: number
          bank_account_id?: string
          created_at?: string
          id?: string
          provider_reference?: string | null
          rider_id?: string
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "withdrawals_bank_account_id_fkey"
            columns: ["bank_account_id"]
            isOneToOne: false
            referencedRelation: "bank_accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "withdrawals_rider_id_fkey"
            columns: ["rider_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      approve_rider: {
        Args: { _rider: string; _status: string }
        Returns: undefined
      }
      has_role: { Args: { _role: string; _user_id: string }; Returns: boolean }
      respond_offer: {
        Args: { _accept: boolean; _offer: string }
        Returns: string
      }
      rider_balances: { Args: never; Returns: Json }
      rider_heartbeat: {
        Args: {
          _accuracy: number
          _lat: number
          _lng: number
          _session: string
        }
        Returns: boolean
      }
      rider_is_available: { Args: { _rider: string }; Returns: boolean }
      set_availability: {
        Args: {
          _accuracy: number
          _device: string
          _lat: number
          _lng: number
          _online: boolean
        }
        Returns: string
      }
      submit_registration: {
        Args: {
          _avatar: string
          _campus: string
          _document: string
          _email: string
          _emergency_name: string
          _emergency_phone: string
          _name: string
          _nin: string
          _vehicle_details: string
          _vehicle_type: string
        }
        Returns: undefined
      }
      transition_ride: {
        Args: { _action: string; _lat: number; _lng: number; _ride: string }
        Returns: string
      }
      verify_trip_pin: {
        Args: { _pin: string; _ride: string }
        Returns: string
      }
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {},
  },
} as const
