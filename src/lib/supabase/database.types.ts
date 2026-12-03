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
          question_mode: "host_paced" | "self_paced";
          current_activity_id: string | null;
          current_room_run_id: string | null;
          created_at: string;
          owner_id: string | null;
        };
        Insert: {
          id?: string;
          room_code?: string;
          title: string;
          status?: "draft" | "live" | "ended";
          question_mode?: "host_paced" | "self_paced";
          current_activity_id?: string | null;
          current_room_run_id?: string | null;
          created_at?: string;
          owner_id?: string | null;
        };
        Update: {
          id?: string;
          room_code?: string;
          title?: string;
          status?: "draft" | "live" | "ended";
          question_mode?: "host_paced" | "self_paced";
          current_activity_id?: string | null;
          current_room_run_id?: string | null;
          created_at?: string;
          owner_id?: string | null;
        };
        Relationships: [];
      };
      activity_room_runs: {
        Row: {
          id: string;
          session_id: string;
          room_code: string;
          status: "live" | "ended";
          question_mode: "host_paced" | "self_paced";
          current_activity_id: string | null;
          opened_at: string;
          ended_at: string | null;
        };
        Insert: {
          id?: string;
          session_id: string;
          room_code: string;
          status: "live" | "ended";
          question_mode?: "host_paced" | "self_paced";
          current_activity_id?: string | null;
          opened_at?: string;
          ended_at?: string | null;
        };
        Update: {
          id?: string;
          session_id?: string;
          room_code?: string;
          status?: "live" | "ended";
          question_mode?: "host_paced" | "self_paced";
          current_activity_id?: string | null;
          opened_at?: string;
          ended_at?: string | null;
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
          room_run_id: string;
          anon_token: string;
          joined_at: string;
          last_seen_at: string;
        };
        Insert: {
          id?: string;
          session_id: string;
          room_run_id: string;
          anon_token: string;
          joined_at?: string;
          last_seen_at?: string;
        };
        Update: {
          id?: string;
          session_id?: string;
          room_run_id?: string;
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
          room_run_id: string;
          payload_json: Json;
          submitted_at: string;
        };
        Insert: {
          id?: string;
          activity_id: string;
          participant_id: string;
          room_run_id: string;
          payload_json: Json;
          submitted_at?: string;
        };
        Update: {
          id?: string;
          activity_id?: string;
          participant_id?: string;
          room_run_id?: string;
          payload_json?: Json;
          submitted_at?: string;
        };
        Relationships: [];
      };
      room_run_summaries: {
        Row: {
          room_run_id: string;
          status: "pending" | "ready" | "failed";
          summary_json: Json | null;
          error_message: string | null;
          model: string | null;
          response_count: number;
          participant_count: number;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          room_run_id: string;
          status: "pending" | "ready" | "failed";
          summary_json?: Json | null;
          error_message?: string | null;
          model?: string | null;
          response_count?: number;
          participant_count?: number;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          room_run_id?: string;
          status?: "pending" | "ready" | "failed";
          summary_json?: Json | null;
          error_message?: string | null;
          model?: string | null;
          response_count?: number;
          participant_count?: number;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
    };
    Views: { [_ in never]: never };
    Functions: {
      generate_room_code: {
        Args: Record<PropertyKey, never>;
        Returns: string;
      };
      get_activity_room_state: {
        Args: {
          p_room_code: string;
          p_anon_token: string;
        };
        Returns: Json;
      };
      join_activity_room: {
        Args: {
          p_room_code: string;
          p_anon_token: string;
        };
        Returns: Json;
      };
      submit_activity_response: {
        Args: {
          p_room_code: string;
          p_anon_token: string;
          p_activity_id: string;
          p_payload_json: Json;
        };
        Returns: undefined;
      };
      open_activity_room: {
        Args: {
          p_session_id: string;
        };
        Returns: Json;
      };
      start_room_activity: {
        Args: {
          p_session_id: string;
          p_activity_id: string;
        };
        Returns: undefined;
      };
      end_activity_room: {
        Args: {
          p_session_id: string;
        };
        Returns: undefined;
      };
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
