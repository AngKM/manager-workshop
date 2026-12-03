export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[];

export type Database = {
  public: {
    Tables: {
      sessions: {
        Row: {
          id: string;
          room_code: string;
          title: string;
          status: "draft" | "live" | "ended";
          current_activity_id: string | null;
          created_at: string;
          owner_id: string | null;
        };
        Insert: {
          id?: string;
          room_code: string;
          title: string;
          status?: "draft" | "live" | "ended";
          current_activity_id?: string | null;
          created_at?: string;
          owner_id?: string | null;
        };
        Update: {
          id?: string;
          room_code?: string;
          title?: string;
          status?: "draft" | "live" | "ended";
          current_activity_id?: string | null;
          created_at?: string;
          owner_id?: string | null;
        };
        Relationships: [];
      };
      activities: {
        Row: {
          id: string;
          session_id: string;
          order_index: number;
          type: "rating" | "poll" | "ranking" | "open_text";
          prompt_text: string;
          category: "strength" | "weakness" | "blocker";
          is_revealed: boolean;
          options_json: Json;
        };
        Insert: {
          id?: string;
          session_id: string;
          order_index: number;
          type: "rating" | "poll" | "ranking" | "open_text";
          prompt_text: string;
          category: "strength" | "weakness" | "blocker";
          is_revealed?: boolean;
          options_json?: Json;
        };
        Update: {
          id?: string;
          session_id?: string;
          order_index?: number;
          type?: "rating" | "poll" | "ranking" | "open_text";
          prompt_text?: string;
          category?: "strength" | "weakness" | "blocker";
          is_revealed?: boolean;
          options_json?: Json;
        };
        Relationships: [];
      };
      participants: {
        Row: {
          id: string;
          session_id: string;
          anon_token: string;
          joined_at: string;
          last_seen_at: string;
        };
        Insert: {
          id?: string;
          session_id: string;
          anon_token: string;
          joined_at?: string;
          last_seen_at?: string;
        };
        Update: {
          id?: string;
          session_id?: string;
          anon_token?: string;
          joined_at?: string;
          last_seen_at?: string;
        };
        Relationships: [];
      };
      responses: {
        Row: {
          id: string;
          activity_id: string;
          participant_id: string;
          payload_json: Json;
          submitted_at: string;
        };
        Insert: {
          id?: string;
          activity_id: string;
          participant_id: string;
          payload_json: Json;
          submitted_at?: string;
        };
        Update: {
          id?: string;
          activity_id?: string;
          participant_id?: string;
          payload_json?: Json;
          submitted_at?: string;
        };
        Relationships: [];
      };
    };
    Views: { [_ in never]: never };
    Functions: {
      reorder_activities: {
        Args: {
          p_session_id: string;
          p_activity_ids: string[];
        };
        Returns: undefined;
      };
    };
    Enums: { [_ in never]: never };
    CompositeTypes: { [_ in never]: never };
  };
};
