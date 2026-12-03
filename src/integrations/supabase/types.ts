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
    PostgrestVersion: "14.15"
  }
  public: {
    Tables: {
      agreement_confirmations: {
        Row: {
          agreement_id: string
          challenge_id: string | null
          confirmed_at: string
          consent_given: boolean
          consent_text: string | null
          email: string | null
          email_verified: boolean
          email_verified_at: string | null
          id: string
          ip_address: string | null
          name: string | null
          party: string
          reviewed_at: string | null
          signature_method: string
          signature_name: string | null
          terms_hash: string
          user_agent: string | null
          user_id: string
          version: number
        }
        Insert: {
          agreement_id: string
          challenge_id?: string | null
          confirmed_at?: string
          consent_given?: boolean
          consent_text?: string | null
          email?: string | null
          email_verified?: boolean
          email_verified_at?: string | null
          id?: string
          ip_address?: string | null
          name?: string | null
          party: string
          reviewed_at?: string | null
          signature_method?: string
          signature_name?: string | null
          terms_hash: string
          user_agent?: string | null
          user_id: string
          version: number
        }
        Update: {
          agreement_id?: string
          challenge_id?: string | null
          confirmed_at?: string
          consent_given?: boolean
          consent_text?: string | null
          email?: string | null
          email_verified?: boolean
          email_verified_at?: string | null
          id?: string
          ip_address?: string | null
          name?: string | null
          party?: string
          reviewed_at?: string | null
          signature_method?: string
          signature_name?: string | null
          terms_hash?: string
          user_agent?: string | null
          user_id?: string
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "agreement_confirmations_agreement_id_fkey"
            columns: ["agreement_id"]
            isOneToOne: false
            referencedRelation: "agreements"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "agreement_confirmations_challenge"
            columns: ["challenge_id"]
            isOneToOne: false
            referencedRelation: "agreement_email_challenges"
            referencedColumns: ["id"]
          },
        ]
      }
      agreement_email_challenges: {
        Row: {
          agreement_id: string
          attempts: number
          code_hash: string
          consumed_at: string | null
          created_at: string
          email: string
          expires_at: string
          id: string
          user_id: string
          verified_at: string | null
          version: number
          voided_at: string | null
        }
        Insert: {
          agreement_id: string
          attempts?: number
          code_hash: string
          consumed_at?: string | null
          created_at?: string
          email: string
          expires_at: string
          id?: string
          user_id: string
          verified_at?: string | null
          version: number
          voided_at?: string | null
        }
        Update: {
          agreement_id?: string
          attempts?: number
          code_hash?: string
          consumed_at?: string | null
          created_at?: string
          email?: string
          expires_at?: string
          id?: string
          user_id?: string
          verified_at?: string | null
          version?: number
          voided_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "agreement_email_challenges_agreement_id_fkey"
            columns: ["agreement_id"]
            isOneToOne: false
            referencedRelation: "agreements"
            referencedColumns: ["id"]
          },
        ]
      }
      payments: {
        Row: {
          agreement_id: string
          amount: number
          created_at: string
          currency: string
          failure_reason: string | null
          id: string
          paid_at: string | null
          payee_id: string
          payer_id: string
          provider: string
          provider_tracker: string | null
          purpose: string
          reference: string
          schedule_index: number
          status: string
          updated_at: string
        }
        Insert: never
        Update: never
        Relationships: []
      }
      agreement_events: {
        Row: {
          actor_id: string | null
          agreement_id: string
          created_at: string
          details: Json | null
          event: string
          id: string
          version: number | null
        }
        Insert: {
          actor_id?: string | null
          agreement_id: string
          created_at?: string
          details?: Json | null
          event: string
          id?: string
          version?: number | null
        }
        Update: {
          actor_id?: string | null
          agreement_id?: string
          created_at?: string
          details?: Json | null
          event?: string
          id?: string
          version?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "agreement_events_agreement_id_fkey"
            columns: ["agreement_id"]
            isOneToOne: false
            referencedRelation: "agreements"
            referencedColumns: ["id"]
          },
        ]
      }
      agreements: {
        Row: {
          agreement_type: string
          amount: number | null
          cancelled_at: string | null
          created_at: string
          entrepreneur_id: string
          executed_at: string | null
          expired_at: string | null
          expires_at: string | null
          final_pdf_at: string | null
          final_pdf_path: string | null
          final_pdf_sha256: string | null
          id: string
          idea_id: string
          investor_id: string
          participation_type: Database["public"]["Enums"]["participation_type"]
          parties: Json | null
          proposal_id: string
          rejected_at: string | null
          rejected_by: string | null
          rejection_reason: string | null
          status: string
          template_version: string
          terms: Json
          terms_hash: string
          updated_at: string
          version: number
        }
        Insert: {
          agreement_type: string
          amount?: number | null
          cancelled_at?: string | null
          created_at?: string
          entrepreneur_id: string
          executed_at?: string | null
          expired_at?: string | null
          expires_at?: string | null
          final_pdf_at?: string | null
          final_pdf_path?: string | null
          final_pdf_sha256?: string | null
          id?: string
          idea_id: string
          investor_id: string
          participation_type?: Database["public"]["Enums"]["participation_type"]
          parties?: Json | null
          proposal_id: string
          rejected_at?: string | null
          rejected_by?: string | null
          rejection_reason?: string | null
          status?: string
          template_version?: string
          terms: Json
          terms_hash: string
          updated_at?: string
          version?: number
        }
        Update: {
          agreement_type?: string
          amount?: number | null
          cancelled_at?: string | null
          created_at?: string
          entrepreneur_id?: string
          executed_at?: string | null
          expired_at?: string | null
          expires_at?: string | null
          final_pdf_at?: string | null
          final_pdf_path?: string | null
          final_pdf_sha256?: string | null
          id?: string
          idea_id?: string
          investor_id?: string
          participation_type?: Database["public"]["Enums"]["participation_type"]
          parties?: Json | null
          proposal_id?: string
          rejected_at?: string | null
          rejected_by?: string | null
          rejection_reason?: string | null
          status?: string
          template_version?: string
          terms?: Json
          terms_hash?: string
          updated_at?: string
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "agreements_idea_id_fkey"
            columns: ["idea_id"]
            isOneToOne: false
            referencedRelation: "ideas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "agreements_proposal_id_fkey"
            columns: ["proposal_id"]
            isOneToOne: true
            referencedRelation: "proposals"
            referencedColumns: ["id"]
          },
        ]
      }
      company_microsites: {
        Row: {
          achievements: Json
          company_business_model: string | null
          company_description: string | null
          company_industry: string | null
          company_logo_url: string | null
          company_name: string
          company_products: string | null
          company_stage: Database["public"]["Enums"]["company_stage"] | null
          company_website: string | null
          created_at: string
          founded_year: number | null
          founding_team: Json
          headquarters: string | null
          id: string
          is_published: boolean
          linkedin_url: string | null
          slug: string
          tagline: string | null
          updated_at: string
          user_id: string
        }
        Insert: {
          achievements?: Json
          company_business_model?: string | null
          company_description?: string | null
          company_industry?: string | null
          company_logo_url?: string | null
          company_name: string
          company_products?: string | null
          company_stage?: Database["public"]["Enums"]["company_stage"] | null
          company_website?: string | null
          created_at?: string
          founded_year?: number | null
          founding_team?: Json
          headquarters?: string | null
          id?: string
          is_published?: boolean
          linkedin_url?: string | null
          slug: string
          tagline?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          achievements?: Json
          company_business_model?: string | null
          company_description?: string | null
          company_industry?: string | null
          company_logo_url?: string | null
          company_name?: string
          company_products?: string | null
          company_stage?: Database["public"]["Enums"]["company_stage"] | null
          company_website?: string | null
          created_at?: string
          founded_year?: number | null
          founding_team?: Json
          headquarters?: string | null
          id?: string
          is_published?: boolean
          linkedin_url?: string | null
          slug?: string
          tagline?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      entrepreneur_microsites: {
        Row: {
          achievements: Json
          company_description: string | null
          company_industry: string | null
          company_role: string | null
          created_at: string
          education: Json
          experience: Json
          is_published: boolean
          linkedin_url: string | null
          skills: string[]
          slug: string
          updated_at: string
          user_id: string
        }
        Insert: {
          achievements?: Json
          company_description?: string | null
          company_industry?: string | null
          company_role?: string | null
          created_at?: string
          education?: Json
          experience?: Json
          is_published?: boolean
          linkedin_url?: string | null
          skills?: string[]
          slug: string
          updated_at?: string
          user_id: string
        }
        Update: {
          achievements?: Json
          company_description?: string | null
          company_industry?: string | null
          company_role?: string | null
          created_at?: string
          education?: Json
          experience?: Json
          is_published?: boolean
          linkedin_url?: string | null
          skills?: string[]
          slug?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      favorites: {
        Row: {
          created_at: string
          id: string
          idea_id: string
          user_id: string
        }
        Insert: {
          created_at?: string
          id?: string
          idea_id: string
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          idea_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "favorites_idea_id_fkey"
            columns: ["idea_id"]
            isOneToOne: false
            referencedRelation: "ideas"
            referencedColumns: ["id"]
          },
        ]
      }
      idea_contributions: {
        Row: {
          agreement_id: string | null
          category: Database["public"]["Enums"]["contribution_category"]
          contributed_on: string
          contributor_id: string | null
          contributor_name: string | null
          contributor_role: string
          created_at: string
          description: string
          id: string
          idea_id: string
          milestone_id: string | null
          pitch_version: number | null
          review_note: string | null
          reviewed_at: string | null
          reviewed_by: string | null
          status: string
          title: string
          withdrawn_at: string | null
        }
        Insert: {
          agreement_id?: string | null
          category: Database["public"]["Enums"]["contribution_category"]
          contributed_on?: string
          contributor_id?: string | null
          contributor_name?: string | null
          contributor_role: string
          created_at?: string
          description: string
          id?: string
          idea_id: string
          milestone_id?: string | null
          pitch_version?: number | null
          review_note?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          status: string
          title: string
          withdrawn_at?: string | null
        }
        Update: {
          agreement_id?: string | null
          category?: Database["public"]["Enums"]["contribution_category"]
          contributed_on?: string
          contributor_id?: string | null
          contributor_name?: string | null
          contributor_role?: string
          created_at?: string
          description?: string
          id?: string
          idea_id?: string
          milestone_id?: string | null
          pitch_version?: number | null
          review_note?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: string
          title?: string
          withdrawn_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "idea_contributions_idea_id_fkey"
            columns: ["idea_id"]
            isOneToOne: false
            referencedRelation: "ideas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "idea_contributions_agreement_id_fkey"
            columns: ["agreement_id"]
            isOneToOne: false
            referencedRelation: "agreements"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "idea_contributions_milestone_id_fkey"
            columns: ["milestone_id"]
            isOneToOne: false
            referencedRelation: "idea_milestones"
            referencedColumns: ["id"]
          },
        ]
      }
      idea_milestones: {
        Row: {
          assigned_at: string | null
          assignee_id: string | null
          closed_at: string | null
          closed_by: string | null
          closing_note: string | null
          created_at: string
          created_by: string | null
          description: string | null
          due_date: string | null
          id: string
          idea_id: string
          kind: string
          started_at: string | null
          started_by: string | null
          status: string
          title: string
        }
        Insert: {
          assigned_at?: string | null
          assignee_id?: string | null
          closed_at?: string | null
          closed_by?: string | null
          closing_note?: string | null
          created_at?: string
          created_by?: string | null
          description?: string | null
          due_date?: string | null
          id?: string
          idea_id: string
          kind?: string
          started_at?: string | null
          started_by?: string | null
          status?: string
          title: string
        }
        Update: {
          assigned_at?: string | null
          assignee_id?: string | null
          closed_at?: string | null
          closed_by?: string | null
          closing_note?: string | null
          created_at?: string
          created_by?: string | null
          description?: string | null
          due_date?: string | null
          id?: string
          idea_id?: string
          kind?: string
          started_at?: string | null
          started_by?: string | null
          status?: string
          title?: string
        }
        Relationships: [
          {
            foreignKeyName: "idea_milestones_idea_id_fkey"
            columns: ["idea_id"]
            isOneToOne: false
            referencedRelation: "ideas"
            referencedColumns: ["id"]
          },
        ]
      }
      idea_origin_records: {
        Row: {
          content_hash: string
          creator_id: string | null
          creator_name: string | null
          idea_id: string
          pitch_version: number
          recorded_at: string
          snapshot: Json
          source: string
          submitted_at: string
        }
        Insert: {
          content_hash: string
          creator_id?: string | null
          creator_name?: string | null
          idea_id: string
          pitch_version: number
          recorded_at?: string
          snapshot: Json
          source?: string
          submitted_at: string
        }
        Update: {
          content_hash?: string
          creator_id?: string | null
          creator_name?: string | null
          idea_id?: string
          pitch_version?: number
          recorded_at?: string
          snapshot?: Json
          source?: string
          submitted_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "idea_origin_records_idea_id_fkey"
            columns: ["idea_id"]
            isOneToOne: true
            referencedRelation: "ideas"
            referencedColumns: ["id"]
          },
        ]
      }
      idea_pitch_details: {
        Row: {
          business_model: string | null
          created_at: string
          financial_estimates: string | null
          idea_id: string
          market_research: string | null
          target_customers: string | null
          updated_at: string
        }
        Insert: {
          business_model?: string | null
          created_at?: string
          financial_estimates?: string | null
          idea_id: string
          market_research?: string | null
          target_customers?: string | null
          updated_at?: string
        }
        Update: {
          business_model?: string | null
          created_at?: string
          financial_estimates?: string | null
          idea_id?: string
          market_research?: string | null
          target_customers?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "idea_pitch_details_idea_id_fkey"
            columns: ["idea_id"]
            isOneToOne: true
            referencedRelation: "ideas"
            referencedColumns: ["id"]
          },
        ]
      }
      idea_presenters: {
        Row: {
          achievements: Json
          company_business_model: string | null
          company_description: string | null
          company_industry: string | null
          company_logo_url: string | null
          company_name: string | null
          company_products: string | null
          company_stage: Database["public"]["Enums"]["company_stage"] | null
          company_website: string | null
          created_at: string
          education: Json
          experience: Json
          founding_team: Json
          idea_id: string
          intro: string | null
          skills: string[]
          updated_at: string
        }
        Insert: {
          achievements?: Json
          company_business_model?: string | null
          company_description?: string | null
          company_industry?: string | null
          company_logo_url?: string | null
          company_name?: string | null
          company_products?: string | null
          company_stage?: Database["public"]["Enums"]["company_stage"] | null
          company_website?: string | null
          created_at?: string
          education?: Json
          experience?: Json
          founding_team?: Json
          idea_id: string
          intro?: string | null
          skills?: string[]
          updated_at?: string
        }
        Update: {
          achievements?: Json
          company_business_model?: string | null
          company_description?: string | null
          company_industry?: string | null
          company_logo_url?: string | null
          company_name?: string | null
          company_products?: string | null
          company_stage?: Database["public"]["Enums"]["company_stage"] | null
          company_website?: string | null
          created_at?: string
          education?: Json
          experience?: Json
          founding_team?: Json
          idea_id?: string
          intro?: string | null
          skills?: string[]
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "idea_presenters_idea_id_fkey"
            columns: ["idea_id"]
            isOneToOne: true
            referencedRelation: "ideas"
            referencedColumns: ["id"]
          },
        ]
      }
      idea_views: {
        Row: {
          created_at: string
          id: string
          idea_id: string
          viewed_on: string
          viewer_id: string
        }
        Insert: {
          created_at?: string
          id?: string
          idea_id: string
          viewed_on?: string
          viewer_id: string
        }
        Update: {
          created_at?: string
          id?: string
          idea_id?: string
          viewed_on?: string
          viewer_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "idea_views_idea_id_fkey"
            columns: ["idea_id"]
            isOneToOne: false
            referencedRelation: "ideas"
            referencedColumns: ["id"]
          },
        ]
      }
      ideas: {
        Row: {
          category: string | null
          cover_image_url: string | null
          created_at: string
          description: string | null
          equity_offered: number | null
          funding_raised: number
          funding_target: number
          has_detailed_pitch: boolean
          id: string
          presenter_type: Database["public"]["Enums"]["idea_presenter_type"]
          stage: Database["public"]["Enums"]["idea_stage"]
          status: Database["public"]["Enums"]["idea_status"]
          tagline: string | null
          title: string
          updated_at: string
          user_id: string
          video_url: string | null
          views_count: number
          visibility: Database["public"]["Enums"]["idea_visibility"]
        }
        Insert: {
          category?: string | null
          cover_image_url?: string | null
          created_at?: string
          description?: string | null
          equity_offered?: number | null
          funding_raised?: number
          funding_target?: number
          has_detailed_pitch?: boolean
          id?: string
          presenter_type?: Database["public"]["Enums"]["idea_presenter_type"]
          stage?: Database["public"]["Enums"]["idea_stage"]
          status?: Database["public"]["Enums"]["idea_status"]
          tagline?: string | null
          title: string
          updated_at?: string
          user_id: string
          video_url?: string | null
          views_count?: number
          visibility?: Database["public"]["Enums"]["idea_visibility"]
        }
        Update: {
          category?: string | null
          cover_image_url?: string | null
          created_at?: string
          description?: string | null
          equity_offered?: number | null
          funding_raised?: number
          funding_target?: number
          has_detailed_pitch?: boolean
          id?: string
          presenter_type?: Database["public"]["Enums"]["idea_presenter_type"]
          stage?: Database["public"]["Enums"]["idea_stage"]
          status?: Database["public"]["Enums"]["idea_status"]
          tagline?: string | null
          title?: string
          updated_at?: string
          user_id?: string
          video_url?: string | null
          views_count?: number
          visibility?: Database["public"]["Enums"]["idea_visibility"]
        }
        Relationships: []
      }
      // Owners may read only the Row columns below (column grants); the CNIC number, its hash and the photo paths
      // are not readable through the API. No inserts or updates from the app: use submit_identity_verification.
      identity_verifications: {
        Row: {
          cnic_last4: string
          id: string
          legal_name: string
          rejection_reason: string | null
          reviewed_at: string | null
          status: "pending" | "verified" | "rejected"
          submitted_at: string
          user_id: string
          verified_name: string | null
        }
        Insert: { [_ in never]: never }
        Update: { [_ in never]: never }
        Relationships: []
      }
      messages: {
        Row: {
          content: string
          created_at: string
          id: string
          read_at: string | null
          recipient_id: string
          sender_id: string
        }
        Insert: {
          content: string
          created_at?: string
          id?: string
          read_at?: string | null
          recipient_id: string
          sender_id: string
        }
        Update: {
          content?: string
          created_at?: string
          id?: string
          read_at?: string | null
          recipient_id?: string
          sender_id?: string
        }
        Relationships: []
      }
      nda_acceptances: {
        Row: {
          accepted_at: string
          id: string
          idea_id: string
          investor_email: string | null
          investor_id: string
          investor_name: string | null
          ip_address: string | null
          nda_hash: string
          nda_text: string
          nda_version: string
          request_id: string
          user_agent: string | null
        }
        Insert: {
          accepted_at?: string
          id?: string
          idea_id: string
          investor_email?: string | null
          investor_id: string
          investor_name?: string | null
          ip_address?: string | null
          nda_hash: string
          nda_text: string
          nda_version: string
          request_id: string
          user_agent?: string | null
        }
        Update: {
          accepted_at?: string
          id?: string
          idea_id?: string
          investor_email?: string | null
          investor_id?: string
          investor_name?: string | null
          ip_address?: string | null
          nda_hash?: string
          nda_text?: string
          nda_version?: string
          request_id?: string
          user_agent?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "nda_acceptances_idea_id_fkey"
            columns: ["idea_id"]
            isOneToOne: false
            referencedRelation: "ideas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "nda_acceptances_nda_version_fkey"
            columns: ["nda_version"]
            isOneToOne: false
            referencedRelation: "nda_templates"
            referencedColumns: ["version"]
          },
          {
            foreignKeyName: "nda_acceptances_request_id_fkey"
            columns: ["request_id"]
            isOneToOne: true
            referencedRelation: "pitch_access_requests"
            referencedColumns: ["id"]
          },
        ]
      }
      nda_templates: {
        Row: {
          body: string
          created_at: string
          title: string
          version: string
        }
        Insert: {
          body: string
          created_at?: string
          title: string
          version: string
        }
        Update: {
          body?: string
          created_at?: string
          title?: string
          version?: string
        }
        Relationships: []
      }
      notifications: {
        Row: {
          body: string | null
          created_at: string
          id: string
          link: string | null
          read_at: string | null
          title: string
          type: string | null
          user_id: string
        }
        Insert: {
          body?: string | null
          created_at?: string
          id?: string
          link?: string | null
          read_at?: string | null
          title: string
          type?: string | null
          user_id: string
        }
        Update: {
          body?: string | null
          created_at?: string
          id?: string
          link?: string | null
          read_at?: string | null
          title?: string
          type?: string | null
          user_id?: string
        }
        Relationships: []
      }
      pitch_access_log: {
        Row: {
          actor_id: string | null
          created_at: string
          details: Json | null
          event: string
          id: string
          idea_id: string
          request_id: string | null
        }
        Insert: {
          actor_id?: string | null
          created_at?: string
          details?: Json | null
          event: string
          id?: string
          idea_id: string
          request_id?: string | null
        }
        Update: {
          actor_id?: string | null
          created_at?: string
          details?: Json | null
          event?: string
          id?: string
          idea_id?: string
          request_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "pitch_access_log_idea_id_fkey"
            columns: ["idea_id"]
            isOneToOne: false
            referencedRelation: "ideas"
            referencedColumns: ["id"]
          },
        ]
      }
      pitch_access_requests: {
        Row: {
          created_at: string
          decided_at: string | null
          id: string
          idea_id: string
          investor_id: string
          message: string | null
          proposal_id: string | null
          status: Database["public"]["Enums"]["pitch_access_status"]
          terms_accepted_at: string | null
        }
        Insert: {
          created_at?: string
          decided_at?: string | null
          id?: string
          idea_id: string
          investor_id: string
          message?: string | null
          proposal_id?: string | null
          status?: Database["public"]["Enums"]["pitch_access_status"]
          terms_accepted_at?: string | null
        }
        Update: {
          created_at?: string
          decided_at?: string | null
          id?: string
          idea_id?: string
          investor_id?: string
          message?: string | null
          proposal_id?: string | null
          status?: Database["public"]["Enums"]["pitch_access_status"]
          terms_accepted_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "pitch_access_requests_idea_id_fkey"
            columns: ["idea_id"]
            isOneToOne: false
            referencedRelation: "ideas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pitch_access_requests_proposal_id_fkey"
            columns: ["proposal_id"]
            isOneToOne: true
            referencedRelation: "proposals"
            referencedColumns: ["id"]
          },
        ]
      }
      pitch_documents: {
        Row: {
          access: string
          category: string
          created_at: string
          file_path: string
          id: string
          idea_id: string
          kind: string
          mime_type: string
          sha256: string
          size_bytes: number
          title: string
          updated_at: string
          uploaded_by: string | null
        }
        Insert: {
          access?: string
          category?: string
          created_at?: string
          file_path: string
          id?: string
          idea_id: string
          kind?: string
          mime_type: string
          sha256: string
          size_bytes: number
          title: string
          updated_at?: string
          uploaded_by?: string | null
        }
        Update: {
          access?: string
          category?: string
          created_at?: string
          file_path?: string
          id?: string
          idea_id?: string
          kind?: string
          mime_type?: string
          sha256?: string
          size_bytes?: number
          title?: string
          updated_at?: string
          uploaded_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "pitch_documents_idea_id_fkey"
            columns: ["idea_id"]
            isOneToOne: false
            referencedRelation: "ideas"
            referencedColumns: ["id"]
          },
        ]
      }
      pitch_versions: {
        Row: {
          change_note: string | null
          changed_fields: string[] | null
          content_hash: string
          created_at: string
          created_by: string | null
          id: string
          idea_id: string
          is_major: boolean
          noted_at: string | null
          snapshot: Json
          version: number
        }
        Insert: {
          change_note?: string | null
          changed_fields?: string[] | null
          content_hash: string
          created_at?: string
          created_by?: string | null
          id?: string
          idea_id: string
          is_major?: boolean
          noted_at?: string | null
          snapshot: Json
          version: number
        }
        Update: {
          change_note?: string | null
          changed_fields?: string[] | null
          content_hash?: string
          created_at?: string
          created_by?: string | null
          id?: string
          idea_id?: string
          is_major?: boolean
          noted_at?: string | null
          snapshot?: Json
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "pitch_versions_idea_id_fkey"
            columns: ["idea_id"]
            isOneToOne: false
            referencedRelation: "ideas"
            referencedColumns: ["id"]
          },
        ]
      }
      policy_acceptances: {
        Row: {
          accepted_at: string
          document: string
          id: string
          ip_address: string | null
          source: string
          user_agent: string | null
          user_id: string
          version: string
        }
        Insert: {
          accepted_at?: string
          document: string
          id?: string
          ip_address?: string | null
          source: string
          user_agent?: string | null
          user_id: string
          version: string
        }
        Update: {
          accepted_at?: string
          document?: string
          id?: string
          ip_address?: string | null
          source?: string
          user_agent?: string | null
          user_id?: string
          version?: string
        }
        Relationships: []
      }
      profiles: {
        Row: {
          avatar_url: string | null
          bio: string | null
          company: string | null
          created_at: string
          full_name: string | null
          headline: string | null
          id: string
          location: string | null
          updated_at: string
          website: string | null
        }
        Insert: {
          avatar_url?: string | null
          bio?: string | null
          company?: string | null
          created_at?: string
          full_name?: string | null
          headline?: string | null
          id: string
          location?: string | null
          updated_at?: string
          website?: string | null
        }
        Update: {
          avatar_url?: string | null
          bio?: string | null
          company?: string | null
          created_at?: string
          full_name?: string | null
          headline?: string | null
          id?: string
          location?: string | null
          updated_at?: string
          website?: string | null
        }
        Relationships: []
      }
      proposals: {
        Row: {
          amount: number | null
          counter_amount: number | null
          counter_equity: number | null
          counter_message: string | null
          counter_terms: Json | null
          created_at: string
          entrepreneur_id: string
          equity: number | null
          id: string
          idea_id: string
          investor_id: string
          message: string | null
          participation_type: Database["public"]["Enums"]["participation_type"]
          responded_at: string | null
          status: Database["public"]["Enums"]["proposal_status"]
          terms: Json
          updated_at: string
        }
        Insert: {
          amount?: number | null
          counter_amount?: number | null
          counter_equity?: number | null
          counter_message?: string | null
          counter_terms?: Json | null
          created_at?: string
          entrepreneur_id: string
          equity?: number | null
          id?: string
          idea_id: string
          investor_id: string
          message?: string | null
          participation_type?: Database["public"]["Enums"]["participation_type"]
          responded_at?: string | null
          status?: Database["public"]["Enums"]["proposal_status"]
          terms?: Json
          updated_at?: string
        }
        Update: {
          amount?: number | null
          counter_amount?: number | null
          counter_equity?: number | null
          counter_message?: string | null
          counter_terms?: Json | null
          created_at?: string
          entrepreneur_id?: string
          equity?: number | null
          id?: string
          idea_id?: string
          investor_id?: string
          message?: string | null
          participation_type?: Database["public"]["Enums"]["participation_type"]
          responded_at?: string | null
          status?: Database["public"]["Enums"]["proposal_status"]
          terms?: Json
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "proposals_idea_id_fkey"
            columns: ["idea_id"]
            isOneToOne: false
            referencedRelation: "ideas"
            referencedColumns: ["id"]
          },
        ]
      }
      reports: {
        Row: {
          created_at: string
          details: string | null
          id: string
          reason: string
          reporter_id: string
          status: string
          target_id: string
          target_type: string
        }
        Insert: {
          created_at?: string
          details?: string | null
          id?: string
          reason: string
          reporter_id: string
          status?: string
          target_id: string
          target_type: string
        }
        Update: {
          created_at?: string
          details?: string | null
          id?: string
          reason?: string
          reporter_id?: string
          status?: string
          target_id?: string
          target_type?: string
        }
        Relationships: []
      }
      startup_kpi_values: {
        Row: {
          created_at: string
          id: string
          idea_id: string
          kpi_id: string
          note: string | null
          recorded_by: string | null
          recorded_for: string
          updated_at: string
          value: number
        }
        Insert: {
          created_at?: string
          id?: string
          idea_id: string
          kpi_id: string
          note?: string | null
          recorded_by?: string | null
          recorded_for: string
          updated_at?: string
          value: number
        }
        Update: {
          created_at?: string
          id?: string
          idea_id?: string
          kpi_id?: string
          note?: string | null
          recorded_by?: string | null
          recorded_for?: string
          updated_at?: string
          value?: number
        }
        Relationships: [
          {
            foreignKeyName: "startup_kpi_values_kpi_id_fkey"
            columns: ["kpi_id"]
            isOneToOne: false
            referencedRelation: "startup_kpis"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "startup_kpi_values_idea_id_fkey"
            columns: ["idea_id"]
            isOneToOne: false
            referencedRelation: "ideas"
            referencedColumns: ["id"]
          },
        ]
      }
      startup_kpis: {
        Row: {
          audience: string
          category: string
          created_at: string
          created_by: string | null
          description: string | null
          id: string
          idea_id: string
          name: string
          target_date: string | null
          target_value: number | null
          unit: string
          updated_at: string
        }
        Insert: {
          audience?: string
          category?: string
          created_at?: string
          created_by?: string | null
          description?: string | null
          id?: string
          idea_id: string
          name: string
          target_date?: string | null
          target_value?: number | null
          unit?: string
          updated_at?: string
        }
        Update: {
          audience?: string
          category?: string
          created_at?: string
          created_by?: string | null
          description?: string | null
          id?: string
          idea_id?: string
          name?: string
          target_date?: string | null
          target_value?: number | null
          unit?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "startup_kpis_idea_id_fkey"
            columns: ["idea_id"]
            isOneToOne: false
            referencedRelation: "ideas"
            referencedColumns: ["id"]
          },
        ]
      }
      user_roles: {
        Row: {
          created_at: string
          id: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Insert: {
          created_at?: string
          id?: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          role?: Database["public"]["Enums"]["app_role"]
          user_id?: string
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      accept_nda: {
        Args: { _nda_version: string; _request_id: string }
        Returns: undefined
      }
      accept_platform_policies: {
        Args: { _privacy_version: string; _terms_version: string }
        Returns: undefined
      }
      current_policy_version: { Args: { _document: string }; Returns: string }
      add_idea_milestone: {
        Args: { _assignee_id?: string | null; _description?: string | null; _due_date?: string | null; _idea_id: string; _kind: string; _title: string }
        Returns: string
      }
      assign_idea_milestone: { Args: { _assignee_id: string | null; _milestone_id: string }; Returns: undefined }
      can_view_startup_kpi: { Args: { _audience: string; _idea_id: string }; Returns: boolean }
      get_startup_performance: { Args: { _idea_id: string; _months?: number }; Returns: Json }
      is_idea_founder: { Args: { _idea_id: string }; Returns: boolean }
      list_my_startups: {
        Args: Record<PropertyKey, never>
        Returns: { company_name: string | null; idea_id: string; is_founder: boolean; roles: string[]; status: string; title: string }[]
      }
      start_idea_milestone: { Args: { _milestone_id: string }; Returns: undefined }
      startup_access_level: { Args: { _idea_id: string }; Returns: string | null }
      add_my_role: {
        Args: { _role: Database["public"]["Enums"]["app_role"] }
        Returns: undefined
      }
      can_view_idea_history: { Args: { _idea_id: string }; Returns: boolean }
      close_idea_milestone: {
        Args: { _milestone_id: string; _note?: string | null; _outcome: string }
        Returns: undefined
      }
      get_idea_history: { Args: { _idea_id: string }; Returns: Json }
      note_pitch_change: {
        Args: { _after_version?: number | null; _idea_id: string; _major?: boolean; _note: string }
        Returns: number | null
      }
      record_contribution: {
        Args: {
          _category: string
          _contributed_on?: string | null
          _description: string
          _idea_id: string
          _milestone_id?: string | null
          _pitch_version?: number | null
          _title: string
        }
        Returns: string
      }
      review_contribution: {
        Args: { _contribution_id: string; _decision: string; _note?: string | null }
        Returns: undefined
      }
      withdraw_contribution: { Args: { _contribution_id: string }; Returns: undefined }
      begin_signing_challenge: {
        Args: { _agreement: string; _code_hash: string; _user: string; _version: number }
        Returns: { challenge_id: string; email: string; idea_title: string; signer_name: string }[]
      }
      cancel_agreement: { Args: { _agreement_id: string }; Returns: undefined }
      check_signing_challenge: {
        Args: { _agreement: string; _code_hash: string; _user: string; _version: number }
        Returns: Json
      }
      confirm_agreement: {
        Args: { _agreement_id: string; _version: number }
        Returns: string
      }
      expire_overdue_agreements: { Args: Record<PropertyKey, never>; Returns: number }
      record_agreement_review: {
        Args: { _agreement_id: string; _version: number }
        Returns: undefined
      }
      record_final_pdf: {
        Args: { _agreement: string; _path: string; _sha256: string }
        Returns: undefined
      }
      reject_agreement: {
        Args: { _agreement_id: string; _reason: string }
        Returns: undefined
      }
      sign_agreement: {
        Args: { _agreement_id: string; _consent: boolean; _legal_name: string; _version: number }
        Returns: string
      }
      void_signing_challenge: { Args: { _challenge: string }; Returns: undefined }
      authorize_pitch_document: {
        Args: { _document_id: string }
        Returns: {
          file_path: string
          is_owner: boolean
          mime_type: string
          title: string
          viewer_email: string
          viewer_name: string
        }[]
      }
      decide_pitch_access: {
        Args: { _decision: string; _request_id: string }
        Returns: undefined
      }
      get_pitch_details: {
        Args: { _idea_id: string }
        Returns: {
          business_model: string
          financial_estimates: string
          is_owner: boolean
          market_research: string
          nda_accepted_at: string
          target_customers: string
          updated_at: string
          viewer_email: string
          viewer_name: string
        }[]
      }
      get_primary_role: {
        Args: { _user_id: string }
        Returns: Database["public"]["Enums"]["app_role"]
      }
      has_pitch_access: { Args: { _idea_id: string }; Returns: boolean }
      has_role: {
        Args: {
          _role: Database["public"]["Enums"]["app_role"]
          _user_id: string
        }
        Returns: boolean
      }
      list_conversations: {
        Args: never
        Returns: {
          last_at: string
          last_message: string
          last_sender_id: string
          other_avatar: string
          other_headline: string
          other_id: string
          other_name: string
          unread_count: number
        }[]
      }
      is_public_pitch_material: {
        Args: { _bucket: string; _path: string }
        Returns: boolean
      }
      list_pitch_documents: {
        Args: { _idea_id: string }
        Returns: {
          access: string
          category: string
          created_at: string
          id: string
          kind: string
          mime_type: string
          size_bytes: number
          title: string
        }[]
      }
      my_idea_stats: {
        Args: never
        Returns: {
          idea_id: string
          saves: number
          views: number
        }[]
      }
      my_views_by_day: {
        Args: { _days?: number }
        Returns: {
          day: string
          views: number
        }[]
      }
      my_profile_completion: { Args: never; Returns: Json }
      pitch_document_count: { Args: { _idea_id: string }; Returns: number }
      pitch_material_bucket: { Args: { _kind: string }; Returns: string }
      record_idea_view: { Args: { _idea_id: string }; Returns: undefined }
      record_pitch_version: {
        Args: { _at?: string; _idea_id: string }
        Returns: undefined
      }
      request_idea_unlock: {
        Args: {
          _accept_terms: boolean
          _amount: number | null
          _equity: number | null
          _idea_id: string
          _message: string
          _nda_version: string
          _participation_type: Database["public"]["Enums"]["participation_type"]
          _terms: Json
        }
        Returns: string
      }
      request_pitch_access: {
        Args: { _idea_id: string; _message?: string }
        Returns: string
      }
      respond_to_proposal: {
        Args: {
          _action: string
          _amount?: number
          _equity?: number
          _message?: string
          _proposal_id: string
          _terms?: Json
        }
        Returns: undefined
      }
      save_agreement_terms: {
        Args: { _agreement_id: string; _terms: Json; _type: string }
        Returns: number
      }
      set_signup_role: {
        Args: { _role: Database["public"]["Enums"]["app_role"] }
        Returns: undefined
      }
      submit_identity_verification: {
        Args: {
          _back_path: string
          _cnic: string
          _consent: boolean
          _front_path: string
          _legal_name: string
          _selfie_path: string
        }
        Returns: Json
      }
      verified_entrepreneurs: {
        Args: { _user_ids: string[] }
        Returns: { user_id: string; verified_at: string }[]
      }
    }
    Enums: {
      app_role: "admin" | "entrepreneur" | "investor"
      company_stage: "idea" | "startup" | "early_stage" | "established"
      contribution_category:
        | "business_strategy"
        | "product_development"
        | "technical"
        | "marketing"
        | "research_planning"
        | "task_milestone"
        | "other"
      idea_presenter_type: "individual" | "company"
      idea_stage: "idea" | "prototype" | "mvp" | "early_revenue" | "scaling"
      idea_status: "draft" | "pending" | "published" | "archived" | "rejected"
      idea_visibility: "public" | "private" | "unlisted"
      participation_type: "co_founder" | "equity_holder" | "investor" | "contractor"
      pitch_access_status: "pending" | "approved" | "rejected" | "revoked" | "withdrawn"
      proposal_status:
        | "pending"
        | "accepted"
        | "rejected"
        | "countered"
        | "withdrawn"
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
    Enums: {
      app_role: ["admin", "entrepreneur", "investor"],
      company_stage: ["idea", "startup", "early_stage", "established"],
      contribution_category: [
        "business_strategy",
        "product_development",
        "technical",
        "marketing",
        "research_planning",
        "task_milestone",
        "other",
      ],
      idea_presenter_type: ["individual", "company"],
      idea_stage: ["idea", "prototype", "mvp", "early_revenue", "scaling"],
      idea_status: ["draft", "pending", "published", "archived", "rejected"],
      idea_visibility: ["public", "private", "unlisted"],
      participation_type: ["co_founder", "equity_holder", "investor", "contractor"],
      pitch_access_status: ["pending", "approved", "rejected", "revoked", "withdrawn"],
      proposal_status: [
        "pending",
        "accepted",
        "rejected",
        "countered",
        "withdrawn",
      ],
    },
  },
} as const
