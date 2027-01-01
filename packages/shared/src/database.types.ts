export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

export type Database = {
  public: {
    Tables: {
      ai_actions: {
        Row: {
          builtin: string | null;
          created_at: string;
          hidden: boolean;
          icon: string | null;
          id: string;
          instruction: string;
          knowledge: string;
          name: string;
          output: string;
          owner_id: string;
          period_days: number | null;
          position: number;
          result_type_id: string | null;
          space_id: string | null;
          target: string;
          type_id: string | null;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          builtin?: string | null;
          created_at?: string;
          hidden?: boolean;
          icon?: string | null;
          id?: string;
          instruction: string;
          knowledge?: string;
          name: string;
          output?: string;
          owner_id?: string;
          period_days?: number | null;
          position?: number;
          result_type_id?: string | null;
          space_id?: string | null;
          target?: string;
          type_id?: string | null;
          updated_at?: string;
        };
        Update: {
          builtin?: string | null;
          created_at?: string;
          hidden?: boolean;
          icon?: string | null;
          id?: string;
          instruction?: string;
          knowledge?: string;
          name?: string;
          output?: string;
          owner_id?: string;
          period_days?: number | null;
          position?: number;
          result_type_id?: string | null;
          space_id?: string | null;
          target?: string;
          type_id?: string | null;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'ai_actions_result_type_id_fkey';
            columns: ['result_type_id'];
            isOneToOne: false;
            referencedRelation: 'entry_types';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'ai_actions_space_id_owner_id_fkey';
            columns: ['space_id', 'owner_id'];
            isOneToOne: false;
            referencedRelation: 'spaces';
            referencedColumns: ['id', 'owner_id'];
          },
          {
            foreignKeyName: 'ai_actions_type_id_owner_id_fkey';
            columns: ['type_id', 'owner_id'];
            isOneToOne: false;
            referencedRelation: 'entry_types';
            referencedColumns: ['id', 'owner_id'];
          },
        ];
      };
      ai_profile: {
        Row: {
          created_at: string;
          generated: string;
          notes: string;
          owner_id: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          generated?: string;
          notes?: string;
          owner_id?: string;
          updated_at?: string;
        };
        Update: {
          created_at?: string;
          generated?: string;
          notes?: string;
          owner_id?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      ai_proposals: {
        Row: {
          capture_id: string | null;
          created_at: string;
          decided_at: string | null;
          id: string;
          op: string;
          origin: string;
          owner_id: string;
          payload: NonNullable<Json>;
          position: number;
          preview: NonNullable<Json>;
          quote: string | null;
          reason: string;
          result: Json | null;
          status: string;
          subject_entry_id: string | null;
          target_entry_id: string | null;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          capture_id?: string | null;
          created_at?: string;
          decided_at?: string | null;
          id?: string;
          op: string;
          origin?: string;
          owner_id?: string;
          payload?: NonNullable<Json>;
          position?: number;
          preview?: NonNullable<Json>;
          quote?: string | null;
          reason?: string;
          result?: Json | null;
          status?: string;
          subject_entry_id?: string | null;
          target_entry_id?: string | null;
          updated_at?: string;
        };
        Update: {
          capture_id?: string | null;
          created_at?: string;
          decided_at?: string | null;
          id?: string;
          op?: string;
          origin?: string;
          owner_id?: string;
          payload?: NonNullable<Json>;
          position?: number;
          preview?: NonNullable<Json>;
          quote?: string | null;
          reason?: string;
          result?: Json | null;
          status?: string;
          subject_entry_id?: string | null;
          target_entry_id?: string | null;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'ai_proposals_capture_id_owner_id_fkey';
            columns: ['capture_id', 'owner_id'];
            isOneToOne: false;
            referencedRelation: 'captures';
            referencedColumns: ['id', 'owner_id'];
          },
          {
            foreignKeyName: 'ai_proposals_subject_fkey';
            columns: ['subject_entry_id', 'owner_id'];
            isOneToOne: false;
            referencedRelation: 'entries';
            referencedColumns: ['id', 'owner_id'];
          },
          {
            foreignKeyName: 'ai_proposals_target_entry_id_owner_id_fkey';
            columns: ['target_entry_id', 'owner_id'];
            isOneToOne: false;
            referencedRelation: 'entries';
            referencedColumns: ['id', 'owner_id'];
          },
        ];
      };
      ai_usage: {
        Row: {
          created_at: string;
          feature: string;
          id: string;
          input_tokens: number;
          model: string;
          ok: boolean;
          output_tokens: number;
          owner_id: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          feature: string;
          id?: string;
          input_tokens?: number;
          model?: string;
          ok: boolean;
          output_tokens?: number;
          owner_id?: string;
        };
        Update: {
          created_at?: string;
          feature?: string;
          id?: string;
          input_tokens?: number;
          model?: string;
          ok?: boolean;
          output_tokens?: number;
          owner_id?: string;
        };
        Relationships: [];
      };
      automations: {
        Row: {
          builtin: string | null;
          created_at: string;
          field: string;
          hidden: boolean;
          id: string;
          only_from: Json | null;
          owner_id: string;
          position: number;
          trigger: string;
          type_id: string;
          updated_at: string;
          value: NonNullable<Json>;
          when_field: string | null;
          when_value: Json | null;
        };
        ComputedFields: never;
        Insert: {
          builtin?: string | null;
          created_at?: string;
          field: string;
          hidden?: boolean;
          id?: string;
          only_from?: Json | null;
          owner_id?: string;
          position?: number;
          trigger: string;
          type_id: string;
          updated_at?: string;
          value: NonNullable<Json>;
          when_field?: string | null;
          when_value?: Json | null;
        };
        Update: {
          builtin?: string | null;
          created_at?: string;
          field?: string;
          hidden?: boolean;
          id?: string;
          only_from?: Json | null;
          owner_id?: string;
          position?: number;
          trigger?: string;
          type_id?: string;
          updated_at?: string;
          value?: NonNullable<Json>;
          when_field?: string | null;
          when_value?: Json | null;
        };
        Relationships: [
          {
            foreignKeyName: 'automations_type_id_owner_id_fkey';
            columns: ['type_id', 'owner_id'];
            isOneToOne: false;
            referencedRelation: 'entry_types';
            referencedColumns: ['id', 'owner_id'];
          },
        ];
      };
      captures: {
        Row: {
          created_at: string;
          id: string;
          mode: string;
          origin: string;
          owner_id: string;
          raw_text: string;
          session_entry_id: string | null;
          status: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          id?: string;
          mode?: string;
          origin?: string;
          owner_id?: string;
          raw_text: string;
          session_entry_id?: string | null;
          status?: string;
          updated_at?: string;
        };
        Update: {
          created_at?: string;
          id?: string;
          mode?: string;
          origin?: string;
          owner_id?: string;
          raw_text?: string;
          session_entry_id?: string | null;
          status?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'captures_session_entry_id_owner_id_fkey';
            columns: ['session_entry_id', 'owner_id'];
            isOneToOne: false;
            referencedRelation: 'entries';
            referencedColumns: ['id', 'owner_id'];
          },
        ];
      };
      dashboards: {
        Row: {
          created_at: string;
          id: string;
          owner_id: string;
          space_id: string | null;
          updated_at: string;
          widgets: NonNullable<Json>;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          id?: string;
          owner_id?: string;
          space_id?: string | null;
          updated_at?: string;
          widgets?: NonNullable<Json>;
        };
        Update: {
          created_at?: string;
          id?: string;
          owner_id?: string;
          space_id?: string | null;
          updated_at?: string;
          widgets?: NonNullable<Json>;
        };
        Relationships: [
          {
            foreignKeyName: 'dashboards_space_id_owner_id_fkey';
            columns: ['space_id', 'owner_id'];
            isOneToOne: false;
            referencedRelation: 'spaces';
            referencedColumns: ['id', 'owner_id'];
          },
        ];
      };
      day_notes: {
        Row: {
          created_at: string;
          day: string;
          note: string;
          owner_id: string;
          rating: number | null;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          day: string;
          note?: string;
          owner_id?: string;
          rating?: number | null;
          updated_at?: string;
        };
        Update: {
          created_at?: string;
          day?: string;
          note?: string;
          owner_id?: string;
          rating?: number | null;
          updated_at?: string;
        };
        Relationships: [];
      };
      entries: {
        Row: {
          content: Json | null;
          content_text: string;
          created_at: string;
          deleted_at: string | null;
          fields: NonNullable<Json>;
          id: string;
          owner_id: string;
          public_slug: string | null;
          raw_text: string | null;
          search: unknown;
          title: string;
          type_id: string;
          updated_at: string;
          visibility: string;
        };
        ComputedFields: never;
        Insert: {
          content?: Json | null;
          content_text?: string;
          created_at?: string;
          deleted_at?: string | null;
          fields?: NonNullable<Json>;
          id?: string;
          owner_id?: string;
          public_slug?: string | null;
          raw_text?: string | null;
          search?: never;
          title?: string;
          type_id: string;
          updated_at?: string;
          visibility?: string;
        };
        Update: {
          content?: Json | null;
          content_text?: string;
          created_at?: string;
          deleted_at?: string | null;
          fields?: NonNullable<Json>;
          id?: string;
          owner_id?: string;
          public_slug?: string | null;
          raw_text?: string | null;
          search?: never;
          title?: string;
          type_id?: string;
          updated_at?: string;
          visibility?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'entries_type_id_owner_id_fkey';
            columns: ['type_id', 'owner_id'];
            isOneToOne: false;
            referencedRelation: 'entry_types';
            referencedColumns: ['id', 'owner_id'];
          },
        ];
      };
      entry_changes: {
        Row: {
          created_at: string;
          entry_id: string;
          field: string;
          id: string;
          owner_id: string;
          session_id: string | null;
          value_after: Json | null;
          value_before: Json | null;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          entry_id: string;
          field: string;
          id?: string;
          owner_id?: string;
          session_id?: string | null;
          value_after?: Json | null;
          value_before?: Json | null;
        };
        Update: {
          created_at?: string;
          entry_id?: string;
          field?: string;
          id?: string;
          owner_id?: string;
          session_id?: string | null;
          value_after?: Json | null;
          value_before?: Json | null;
        };
        Relationships: [
          {
            foreignKeyName: 'entry_changes_entry_id_owner_id_fkey';
            columns: ['entry_id', 'owner_id'];
            isOneToOne: false;
            referencedRelation: 'entries';
            referencedColumns: ['id', 'owner_id'];
          },
          {
            foreignKeyName: 'entry_changes_session_id_owner_id_fkey';
            columns: ['session_id', 'owner_id'];
            isOneToOne: false;
            referencedRelation: 'entries';
            referencedColumns: ['id', 'owner_id'];
          },
        ];
      };
      entry_embeddings: {
        Row: {
          created_at: string;
          embedding: string;
          entry_id: string;
          model: string;
          owner_id: string;
          text_hash: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          embedding: string;
          entry_id: string;
          model: string;
          owner_id?: string;
          text_hash: string;
          updated_at?: string;
        };
        Update: {
          created_at?: string;
          embedding?: string;
          entry_id?: string;
          model?: string;
          owner_id?: string;
          text_hash?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'entry_embeddings_entry_id_owner_id_fkey';
            columns: ['entry_id', 'owner_id'];
            isOneToOne: false;
            referencedRelation: 'entries';
            referencedColumns: ['id', 'owner_id'];
          },
        ];
      };
      entry_spaces: {
        Row: {
          created_at: string;
          entry_id: string;
          owner_id: string;
          space_id: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          entry_id: string;
          owner_id?: string;
          space_id: string;
        };
        Update: {
          created_at?: string;
          entry_id?: string;
          owner_id?: string;
          space_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'entry_spaces_entry_id_owner_id_fkey';
            columns: ['entry_id', 'owner_id'];
            isOneToOne: false;
            referencedRelation: 'entries';
            referencedColumns: ['id', 'owner_id'];
          },
          {
            foreignKeyName: 'entry_spaces_space_id_owner_id_fkey';
            columns: ['space_id', 'owner_id'];
            isOneToOne: false;
            referencedRelation: 'spaces';
            referencedColumns: ['id', 'owner_id'];
          },
        ];
      };
      entry_types: {
        Row: {
          app: string | null;
          color: string | null;
          created_at: string;
          display: NonNullable<Json>;
          fields: NonNullable<Json>;
          icon: string | null;
          id: string;
          name: string;
          owner_id: string;
          system_kind: string | null;
          template: Json | null;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          app?: string | null;
          color?: string | null;
          created_at?: string;
          display?: NonNullable<Json>;
          fields?: NonNullable<Json>;
          icon?: string | null;
          id?: string;
          name: string;
          owner_id?: string;
          system_kind?: string | null;
          template?: Json | null;
          updated_at?: string;
        };
        Update: {
          app?: string | null;
          color?: string | null;
          created_at?: string;
          display?: NonNullable<Json>;
          fields?: NonNullable<Json>;
          icon?: string | null;
          id?: string;
          name?: string;
          owner_id?: string;
          system_kind?: string | null;
          template?: Json | null;
          updated_at?: string;
        };
        Relationships: [];
      };
      entry_versions: {
        Row: {
          actor: string;
          created_at: string;
          entry_id: string;
          id: string;
          owner_id: string;
          reason: string | null;
          snapshot: NonNullable<Json>;
        };
        ComputedFields: never;
        Insert: {
          actor: string;
          created_at?: string;
          entry_id: string;
          id?: string;
          owner_id?: string;
          reason?: string | null;
          snapshot: NonNullable<Json>;
        };
        Update: {
          actor?: string;
          created_at?: string;
          entry_id?: string;
          id?: string;
          owner_id?: string;
          reason?: string | null;
          snapshot?: NonNullable<Json>;
        };
        Relationships: [
          {
            foreignKeyName: 'entry_versions_entry_id_owner_id_fkey';
            columns: ['entry_id', 'owner_id'];
            isOneToOne: false;
            referencedRelation: 'entries';
            referencedColumns: ['id', 'owner_id'];
          },
        ];
      };
      file_pages: {
        Row: {
          created_at: string;
          file_id: string;
          id: string;
          owner_id: string;
          page: number;
          search: unknown;
          text: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          file_id: string;
          id?: string;
          owner_id?: string;
          page: number;
          search?: never;
          text?: string;
          updated_at?: string;
        };
        Update: {
          created_at?: string;
          file_id?: string;
          id?: string;
          owner_id?: string;
          page?: number;
          search?: never;
          text?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'file_pages_file_id_owner_id_fkey';
            columns: ['file_id', 'owner_id'];
            isOneToOne: false;
            referencedRelation: 'files';
            referencedColumns: ['id', 'owner_id'];
          },
        ];
      };
      files: {
        Row: {
          bucket: string;
          capture_id: string | null;
          created_at: string;
          entry_id: string | null;
          extract_status: string;
          id: string;
          kind: string;
          mime: string | null;
          name: string;
          owner_id: string;
          page_count: number | null;
          path: string;
          size_bytes: number | null;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          bucket: string;
          capture_id?: string | null;
          created_at?: string;
          entry_id?: string | null;
          extract_status?: string;
          id?: string;
          kind: string;
          mime?: string | null;
          name: string;
          owner_id?: string;
          page_count?: number | null;
          path: string;
          size_bytes?: number | null;
          updated_at?: string;
        };
        Update: {
          bucket?: string;
          capture_id?: string | null;
          created_at?: string;
          entry_id?: string | null;
          extract_status?: string;
          id?: string;
          kind?: string;
          mime?: string | null;
          name?: string;
          owner_id?: string;
          page_count?: number | null;
          path?: string;
          size_bytes?: number | null;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'files_capture_fkey';
            columns: ['capture_id', 'owner_id'];
            isOneToOne: false;
            referencedRelation: 'captures';
            referencedColumns: ['id', 'owner_id'];
          },
          {
            foreignKeyName: 'files_entry_id_owner_id_fkey';
            columns: ['entry_id', 'owner_id'];
            isOneToOne: false;
            referencedRelation: 'entries';
            referencedColumns: ['id', 'owner_id'];
          },
        ];
      };
      github_accounts: {
        Row: {
          created_at: string;
          expires_at: string | null;
          login: string;
          owner_id: string;
          token_cipher: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          expires_at?: string | null;
          login: string;
          owner_id?: string;
          token_cipher: string;
          updated_at?: string;
        };
        Update: {
          created_at?: string;
          expires_at?: string | null;
          login?: string;
          owner_id?: string;
          token_cipher?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      link_previews: {
        Row: {
          created_at: string;
          data: NonNullable<Json>;
          fetched_at: string;
          id: string;
          kind: string;
          owner_id: string;
          ref: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          data: NonNullable<Json>;
          fetched_at?: string;
          id?: string;
          kind: string;
          owner_id?: string;
          ref: string;
          updated_at?: string;
        };
        Update: {
          created_at?: string;
          data?: NonNullable<Json>;
          fetched_at?: string;
          id?: string;
          kind?: string;
          owner_id?: string;
          ref?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      profiles: {
        Row: {
          created_at: string;
          display_name: string | null;
          id: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          display_name?: string | null;
          id: string;
          updated_at?: string;
        };
        Update: {
          created_at?: string;
          display_name?: string | null;
          id?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      relations: {
        Row: {
          created_at: string;
          from_id: string;
          id: string;
          kind: string;
          note: string | null;
          owner_id: string;
          to_id: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          from_id: string;
          id?: string;
          kind: string;
          note?: string | null;
          owner_id?: string;
          to_id: string;
          updated_at?: string;
        };
        Update: {
          created_at?: string;
          from_id?: string;
          id?: string;
          kind?: string;
          note?: string | null;
          owner_id?: string;
          to_id?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'relations_from_id_owner_id_fkey';
            columns: ['from_id', 'owner_id'];
            isOneToOne: false;
            referencedRelation: 'entries';
            referencedColumns: ['id', 'owner_id'];
          },
          {
            foreignKeyName: 'relations_to_id_owner_id_fkey';
            columns: ['to_id', 'owner_id'];
            isOneToOne: false;
            referencedRelation: 'entries';
            referencedColumns: ['id', 'owner_id'];
          },
        ];
      };
      skill_item_resources: {
        Row: {
          created_at: string;
          entry_id: string;
          file_id: string | null;
          id: string;
          item_id: string;
          owner_id: string;
          page: number | null;
          position: number;
          start_s: number | null;
          transcript_id: string | null;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          entry_id: string;
          file_id?: string | null;
          id?: string;
          item_id: string;
          owner_id?: string;
          page?: number | null;
          position?: number;
          start_s?: number | null;
          transcript_id?: string | null;
        };
        Update: {
          created_at?: string;
          entry_id?: string;
          file_id?: string | null;
          id?: string;
          item_id?: string;
          owner_id?: string;
          page?: number | null;
          position?: number;
          start_s?: number | null;
          transcript_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: 'skill_item_resources_entry_fkey';
            columns: ['entry_id', 'owner_id'];
            isOneToOne: false;
            referencedRelation: 'entries';
            referencedColumns: ['id', 'owner_id'];
          },
          {
            foreignKeyName: 'skill_item_resources_file_fkey';
            columns: ['file_id', 'owner_id'];
            isOneToOne: false;
            referencedRelation: 'files';
            referencedColumns: ['id', 'owner_id'];
          },
          {
            foreignKeyName: 'skill_item_resources_item_fkey';
            columns: ['item_id', 'owner_id'];
            isOneToOne: false;
            referencedRelation: 'skill_items';
            referencedColumns: ['id', 'owner_id'];
          },
          {
            foreignKeyName: 'skill_item_resources_transcript_fkey';
            columns: ['transcript_id', 'owner_id'];
            isOneToOne: false;
            referencedRelation: 'transcripts';
            referencedColumns: ['id', 'owner_id'];
          },
        ];
      };
      skill_items: {
        Row: {
          created_at: string;
          done: boolean;
          done_at: string | null;
          evidence_entry_id: string | null;
          id: string;
          label: string;
          owner_id: string;
          position: number;
          skill_id: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          done?: boolean;
          done_at?: string | null;
          evidence_entry_id?: string | null;
          id?: string;
          label: string;
          owner_id?: string;
          position?: number;
          skill_id: string;
          updated_at?: string;
        };
        Update: {
          created_at?: string;
          done?: boolean;
          done_at?: string | null;
          evidence_entry_id?: string | null;
          id?: string;
          label?: string;
          owner_id?: string;
          position?: number;
          skill_id?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'skill_items_evidence_entry_id_owner_id_fkey';
            columns: ['evidence_entry_id', 'owner_id'];
            isOneToOne: false;
            referencedRelation: 'entries';
            referencedColumns: ['id', 'owner_id'];
          },
          {
            foreignKeyName: 'skill_items_skill_id_owner_id_fkey';
            columns: ['skill_id', 'owner_id'];
            isOneToOne: false;
            referencedRelation: 'entries';
            referencedColumns: ['id', 'owner_id'];
          },
        ];
      };
      spaces: {
        Row: {
          archived_at: string | null;
          color: string | null;
          created_at: string;
          description: string | null;
          icon: string | null;
          id: string;
          name: string;
          notebook_url: string | null;
          owner_id: string;
          position: number;
          settings: NonNullable<Json>;
          training_formats: string[];
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          archived_at?: string | null;
          color?: string | null;
          created_at?: string;
          description?: string | null;
          icon?: string | null;
          id?: string;
          name: string;
          notebook_url?: string | null;
          owner_id?: string;
          position?: number;
          settings?: NonNullable<Json>;
          training_formats?: string[];
          updated_at?: string;
        };
        Update: {
          archived_at?: string | null;
          color?: string | null;
          created_at?: string;
          description?: string | null;
          icon?: string | null;
          id?: string;
          name?: string;
          notebook_url?: string | null;
          owner_id?: string;
          position?: number;
          settings?: NonNullable<Json>;
          training_formats?: string[];
          updated_at?: string;
        };
        Relationships: [];
      };
      storage_cleanup: {
        Row: {
          bucket: string;
          created_at: string;
          id: number;
          owner_id: string;
          path: string;
        };
        ComputedFields: never;
        Insert: {
          bucket: string;
          created_at?: string;
          id?: never;
          owner_id: string;
          path: string;
        };
        Update: {
          bucket?: string;
          created_at?: string;
          id?: never;
          owner_id?: string;
          path?: string;
        };
        Relationships: [];
      };
      tierlist_placements: {
        Row: {
          created_at: string;
          entry_id: string;
          owner_id: string;
          rank: number;
          tier: string;
          updated_at: string;
          view_id: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          entry_id: string;
          owner_id?: string;
          rank?: number;
          tier: string;
          updated_at?: string;
          view_id: string;
        };
        Update: {
          created_at?: string;
          entry_id?: string;
          owner_id?: string;
          rank?: number;
          tier?: string;
          updated_at?: string;
          view_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'tierlist_placements_entry_id_owner_id_fkey';
            columns: ['entry_id', 'owner_id'];
            isOneToOne: false;
            referencedRelation: 'entries';
            referencedColumns: ['id', 'owner_id'];
          },
          {
            foreignKeyName: 'tierlist_placements_view_id_owner_id_fkey';
            columns: ['view_id', 'owner_id'];
            isOneToOne: false;
            referencedRelation: 'views';
            referencedColumns: ['id', 'owner_id'];
          },
        ];
      };
      training_items: {
        Row: {
          answer: Json | null;
          answer_file_id: string | null;
          answered_at: string | null;
          citations: NonNullable<Json>;
          created_at: string;
          expected: NonNullable<Json>;
          feedback: string | null;
          id: string;
          kind: string;
          owner_id: string;
          position: number;
          prompt: NonNullable<Json>;
          result: string | null;
          rubric: string | null;
          self_assessed: boolean;
          targets: NonNullable<Json>;
          training_id: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          answer?: Json | null;
          answer_file_id?: string | null;
          answered_at?: string | null;
          citations?: NonNullable<Json>;
          created_at?: string;
          expected?: NonNullable<Json>;
          feedback?: string | null;
          id?: string;
          kind: string;
          owner_id?: string;
          position: number;
          prompt: NonNullable<Json>;
          result?: string | null;
          rubric?: string | null;
          self_assessed?: boolean;
          targets?: NonNullable<Json>;
          training_id: string;
          updated_at?: string;
        };
        Update: {
          answer?: Json | null;
          answer_file_id?: string | null;
          answered_at?: string | null;
          citations?: NonNullable<Json>;
          created_at?: string;
          expected?: NonNullable<Json>;
          feedback?: string | null;
          id?: string;
          kind?: string;
          owner_id?: string;
          position?: number;
          prompt?: NonNullable<Json>;
          result?: string | null;
          rubric?: string | null;
          self_assessed?: boolean;
          targets?: NonNullable<Json>;
          training_id?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'training_items_answer_file_id_owner_id_fkey';
            columns: ['answer_file_id', 'owner_id'];
            isOneToOne: false;
            referencedRelation: 'files';
            referencedColumns: ['id', 'owner_id'];
          },
          {
            foreignKeyName: 'training_items_training_id_owner_id_fkey';
            columns: ['training_id', 'owner_id'];
            isOneToOne: false;
            referencedRelation: 'entries';
            referencedColumns: ['id', 'owner_id'];
          },
        ];
      };
      transcript_segments: {
        Row: {
          created_at: string;
          end_s: number;
          id: string;
          owner_id: string;
          search: unknown;
          start_s: number;
          text: string;
          transcript_id: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          end_s: number;
          id?: string;
          owner_id?: string;
          search?: never;
          start_s: number;
          text: string;
          transcript_id: string;
        };
        Update: {
          created_at?: string;
          end_s?: number;
          id?: string;
          owner_id?: string;
          search?: never;
          start_s?: number;
          text?: string;
          transcript_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'transcript_segments_transcript_id_owner_id_fkey';
            columns: ['transcript_id', 'owner_id'];
            isOneToOne: false;
            referencedRelation: 'transcripts';
            referencedColumns: ['id', 'owner_id'];
          },
        ];
      };
      transcripts: {
        Row: {
          created_at: string;
          done_s: number;
          duration_s: number;
          entry_id: string;
          exact_times: boolean | null;
          id: string;
          language: string | null;
          name: string;
          owner_id: string;
          source_kind: string;
          source_ref: string | null;
          status: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          done_s?: number;
          duration_s: number;
          entry_id: string;
          exact_times?: boolean | null;
          id?: string;
          language?: string | null;
          name: string;
          owner_id?: string;
          source_kind: string;
          source_ref?: string | null;
          status?: string;
          updated_at?: string;
        };
        Update: {
          created_at?: string;
          done_s?: number;
          duration_s?: number;
          entry_id?: string;
          exact_times?: boolean | null;
          id?: string;
          language?: string | null;
          name?: string;
          owner_id?: string;
          source_kind?: string;
          source_ref?: string | null;
          status?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'transcripts_entry_id_owner_id_fkey';
            columns: ['entry_id', 'owner_id'];
            isOneToOne: false;
            referencedRelation: 'entries';
            referencedColumns: ['id', 'owner_id'];
          },
        ];
      };
      type_spaces: {
        Row: {
          created_at: string;
          owner_id: string;
          space_id: string;
          type_id: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          owner_id?: string;
          space_id: string;
          type_id: string;
        };
        Update: {
          created_at?: string;
          owner_id?: string;
          space_id?: string;
          type_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'type_spaces_space_id_owner_id_fkey';
            columns: ['space_id', 'owner_id'];
            isOneToOne: false;
            referencedRelation: 'spaces';
            referencedColumns: ['id', 'owner_id'];
          },
          {
            foreignKeyName: 'type_spaces_type_id_owner_id_fkey';
            columns: ['type_id', 'owner_id'];
            isOneToOne: false;
            referencedRelation: 'entry_types';
            referencedColumns: ['id', 'owner_id'];
          },
        ];
      };
      user_settings: {
        Row: {
          ai: NonNullable<Json>;
          created_at: string;
          owner_id: string;
          ui: NonNullable<Json>;
          updated_at: string;
          validation: NonNullable<Json>;
        };
        ComputedFields: never;
        Insert: {
          ai?: NonNullable<Json>;
          created_at?: string;
          owner_id?: string;
          ui?: NonNullable<Json>;
          updated_at?: string;
          validation?: NonNullable<Json>;
        };
        Update: {
          ai?: NonNullable<Json>;
          created_at?: string;
          owner_id?: string;
          ui?: NonNullable<Json>;
          updated_at?: string;
          validation?: NonNullable<Json>;
        };
        Relationships: [];
      };
      views: {
        Row: {
          config: NonNullable<Json>;
          created_at: string;
          id: string;
          layout: string;
          name: string;
          owner_id: string;
          position: number;
          space_id: string | null;
          type_id: string | null;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          config?: NonNullable<Json>;
          created_at?: string;
          id?: string;
          layout: string;
          name: string;
          owner_id?: string;
          position?: number;
          space_id?: string | null;
          type_id?: string | null;
          updated_at?: string;
        };
        Update: {
          config?: NonNullable<Json>;
          created_at?: string;
          id?: string;
          layout?: string;
          name?: string;
          owner_id?: string;
          position?: number;
          space_id?: string | null;
          type_id?: string | null;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'views_space_id_owner_id_fkey';
            columns: ['space_id', 'owner_id'];
            isOneToOne: false;
            referencedRelation: 'spaces';
            referencedColumns: ['id', 'owner_id'];
          },
          {
            foreignKeyName: 'views_type_id_owner_id_fkey';
            columns: ['type_id', 'owner_id'];
            isOneToOne: false;
            referencedRelation: 'entry_types';
            referencedColumns: ['id', 'owner_id'];
          },
        ];
      };
    };
    Views: {
      [_ in never]: never;
    };
    Functions: {
      ai_usage_today: { Args: Record<PropertyKey, never>; Returns: Json };
      apply_kept_changes: { Args: { p_checks?: Json; p_places?: Json }; Returns: undefined };
      apply_kept_edit: {
        Args: { p_at?: string; p_base: Json; p_id: string; p_patch: Json };
        Returns: Json;
      };
      apply_mcp_proposals: { Args: { p_ids: string[] }; Returns: Json };
      apply_source_path: {
        Args: { p_skills: Json; p_source_id: string; p_space_id: string };
        Returns: Json;
      };
      bootstrap_account: {
        Args: { account_email: string; account_id: string };
        Returns: undefined;
      };
      correct_training: { Args: { p_corrections: Json; p_training_id: string }; Returns: number };
      create_capture: {
        Args: { p_files?: Json; p_id: string; p_text: string };
        Returns: {
          created_at: string;
          id: string;
          mode: string;
          origin: string;
          owner_id: string;
          raw_text: string;
          session_entry_id: string | null;
          status: string;
          updated_at: string;
        };
        SetofOptions: {
          from: '*';
          to: 'captures';
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      create_entry: {
        Args: { p_fields?: Json; p_space_ids: string[]; p_title?: string; p_type_id: string };
        Returns: string;
      };
      create_goals: {
        Args: { p_space_id?: string; p_titles: string[]; p_year?: number };
        Returns: string[];
      };
      create_space_with_goals: {
        Args: {
          p_goal_ids?: string[];
          p_skills?: Json;
          p_space: Json;
          p_type_ids?: string[];
          p_types?: Json;
          p_views?: Json;
        };
        Returns: string;
      };
      create_space_with_types: {
        Args: {
          p_skills?: Json;
          p_space: Json;
          p_type_ids?: string[];
          p_types?: Json;
          p_views?: Json;
        };
        Returns: string;
      };
      decide_entry_proposals: {
        Args: { p_accepted: string[]; p_edits?: Json; p_ids: string[] };
        Returns: undefined;
      };
      decide_proposals: {
        Args: { p_accepted: string[]; p_capture_id: string; p_edits?: Json };
        Returns: undefined;
      };
      entries_to_embed: {
        Args: { p_limit?: number; p_model: string };
        Returns: {
          body: string;
          entry_id: string;
          text_hash: string;
          title: string;
        }[];
      };
      entry_links: {
        Args: { p_entry_id: string };
        Returns: {
          created_at: string;
          entry_id: string;
          excerpt: string;
          fields: Json;
          kind: string;
          outgoing: boolean;
          relation_id: string;
          title: string;
          type_id: string;
        }[];
      };
      file_capture_as_session: {
        Args: { p_capture_id: string; p_date: string; p_space_id: string };
        Returns: string;
      };
      file_capture_with_ai: {
        Args: {
          p_capture_id: string;
          p_origin?: string;
          p_proposals?: Json;
          p_raw_text: string;
          p_session: Json;
        };
        Returns: string;
      };
      find_entries: {
        Args: { p_exclude?: string; p_limit?: number; p_query?: string; p_type_id?: string };
        Returns: {
          id: string;
          title: string;
          type_id: string;
          updated_at: string;
        }[];
      };
      finish_training: {
        Args: { p_date: string; p_duration_min: number; p_training_id: string };
        Returns: string;
      };
      github_links: {
        Args: Record<PropertyKey, never>;
        Returns: {
          entry_id: string;
          title: string;
          url: string;
        }[];
      };
      import_backup: { Args: { p_mode: string; p_tables: Json }; Returns: Json };
      import_playlist: { Args: { p_playlist: Json; p_space_id: string }; Returns: Json };
      import_video: { Args: { p_space_id: string; p_video: Json }; Returns: Json };
      link_entries: { Args: { p_from: string; p_kind: string; p_to: string }; Returns: string };
      list_goals: {
        Args: Record<PropertyKey, never>;
        Returns: {
          created_at: string;
          fields: Json;
          id: string;
          space_ids: string[];
          title: string;
          updated_at: string;
        }[];
      };
      list_skills: {
        Args: Record<PropertyKey, never>;
        Returns: {
          created_at: string;
          evidence_count: number;
          fields: Json;
          id: string;
          items_done: number;
          items_total: number;
          last_worked_at: string;
          space_ids: string[];
          title: string;
          updated_at: string;
        }[];
      };
      next_lessons: {
        Args: Record<PropertyKey, never>;
        Returns: {
          lesson_fields: Json;
          lesson_id: string;
          lesson_title: string;
          playlist_id: string;
          playlist_title: string;
          remaining: number;
          space_ids: string[];
        }[];
      };
      read_days: {
        Args: { p_from: string; p_texts?: boolean; p_time_zone: string; p_to: string };
        Returns: Json;
      };
      reorder_skill_items: { Args: { p_ids: string[]; p_skill_id: string }; Returns: undefined };
      replace_transcript: {
        Args: {
          p_exact_times: boolean;
          p_language: string;
          p_moves: Json;
          p_segments: Json;
          p_transcript_id: string;
        };
        Returns: number;
      };
      restore_entry_version: { Args: { p_version_id: string }; Returns: undefined };
      review_training: {
        Args: { p_item_ids: string[]; p_skill_ids: string[]; p_training_id: string };
        Returns: undefined;
      };
      save_ai_settings: { Args: { p_ai?: Json; p_validation?: Json }; Returns: undefined };
      save_file_pages: {
        Args: { p_file_id: string; p_last: boolean; p_pages: string[]; p_start: number };
        Returns: undefined;
      };
      save_transcript_part: {
        Args: {
          p_done_s: number;
          p_exact_times?: boolean;
          p_from_s: number;
          p_language?: string;
          p_last: boolean;
          p_segments: Json;
          p_transcript_id: string;
        };
        Returns: number;
      };
      save_ui_settings: { Args: { p_ui: Json }; Returns: undefined };
      search_all: {
        Args: { p_limit?: number; p_query: string; p_space_id?: string; p_type_id?: string };
        Returns: {
          entry_id: string;
          excerpt: string;
          fields: Json;
          file_id: string;
          file_kind: string;
          file_name: string;
          page: number;
          rank: number;
          space_ids: string[];
          start_s: number;
          title: string;
          transcript_id: string;
          type_id: string;
          updated_at: string;
        }[];
      };
      search_entries: {
        Args: { p_any?: boolean; p_limit?: number; p_query: string };
        Returns: {
          fields: Json;
          id: string;
          rank: number;
          title: string;
          type_id: string;
          updated_at: string;
        }[];
      };
      search_meaning: {
        Args: {
          p_embedding: string;
          p_limit?: number;
          p_model: string;
          p_space_id?: string;
          p_type_id?: string;
        };
        Returns: {
          entry_id: string;
          excerpt: string;
          fields: Json;
          similarity: number;
          space_ids: string[];
          title: string;
          type_id: string;
          updated_at: string;
        }[];
      };
      set_ai_profile_notes: { Args: { p_notes: string }; Returns: undefined };
      set_entry_spaces: { Args: { p_entry_id: string; p_space_ids: string[] }; Returns: undefined };
      set_skill_level: {
        Args: { p_day: string; p_level: number; p_skill_id: string };
        Returns: undefined;
      };
      skill_evidence: {
        Args: { p_skill_id: string };
        Returns: {
          day: string;
          entry_id: string;
          excerpt: string;
          note: string;
          relation_id: string;
          space_ids: string[];
          system_kind: string;
          title: string;
        }[];
      };
      skill_links: {
        Args: Record<PropertyKey, never>;
        Returns: {
          from_id: string;
          id: string;
          kind: string;
          to_id: string;
        }[];
      };
      start_training: {
        Args: {
          p_fields: Json;
          p_items: Json;
          p_space_id: string;
          p_target_ids: string[];
          p_title: string;
        };
        Returns: string;
      };
      store_entry_proposals: {
        Args: { p_entry_id: string; p_kind: string; p_origin?: string; p_proposals?: Json };
        Returns: Json;
      };
      store_mcp_proposals: {
        Args: { p_proposals: Json; p_session_id?: string };
        Returns: string[];
      };
      undo_decisions: { Args: { p_capture_id: string }; Returns: undefined };
      undo_entry_proposals: { Args: { p_ids: string[] }; Returns: undefined };
      unfile_capture: { Args: { p_capture_id: string }; Returns: undefined };
      update_capture: {
        Args: { p_files?: Json; p_id: string; p_text: string };
        Returns: {
          created_at: string;
          id: string;
          mode: string;
          origin: string;
          owner_id: string;
          raw_text: string;
          session_entry_id: string | null;
          status: string;
          updated_at: string;
        };
        SetofOptions: {
          from: '*';
          to: 'captures';
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
    };
    Enums: {
      [_ in never]: never;
    };
    CompositeTypes: {
      [_ in never]: never;
    };
  };
};

type DatabaseWithoutInternals = Omit<Database, '__InternalSupabase'>;

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, 'public'>];

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema['Tables'] & DefaultSchema['Views'])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Tables'] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Views'])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Tables'] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Views'])[TableName] extends {
      Row: infer R;
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema['Tables'] & DefaultSchema['Views'])
    ? (DefaultSchema['Tables'] & DefaultSchema['Views'])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R;
      }
      ? R
      : never
    : never;

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    keyof DefaultSchema['Tables'] | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Tables']
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Tables'][TableName] extends {
      Insert: infer I;
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema['Tables']
    ? DefaultSchema['Tables'][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I;
      }
      ? I
      : never
    : never;

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    keyof DefaultSchema['Tables'] | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Tables']
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Tables'][TableName] extends {
      Update: infer U;
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema['Tables']
    ? DefaultSchema['Tables'][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U;
      }
      ? U
      : never
    : never;

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    keyof DefaultSchema['Enums'] | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions['schema']]['Enums']
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions['schema']]['Enums'][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema['Enums']
    ? DefaultSchema['Enums'][DefaultSchemaEnumNameOrOptions]
    : never;

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    keyof DefaultSchema['CompositeTypes'] | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions['schema']]['CompositeTypes']
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions['schema']]['CompositeTypes'][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema['CompositeTypes']
    ? DefaultSchema['CompositeTypes'][PublicCompositeTypeNameOrOptions]
    : never;

export const Constants = {
  public: {
    Enums: {},
  },
} as const;
