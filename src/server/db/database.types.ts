
export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[]

export type Database = {
  
  "public": {
          Tables: {
            "ai_usage": {
                  Row: {
                    "company_id": string,"cost_cents": number,"cost_micros": number,"created_at": string,"documents": number,"id": string,"month": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "company_id": string,"cost_cents"?: number,"cost_micros"?: number,"created_at"?: string,"documents"?: number,"id"?: string,"month": string,"updated_at"?: string
                  }
                  Update: {
                    "company_id"?: string,"cost_cents"?: number,"cost_micros"?: number,"created_at"?: string,"documents"?: number,"id"?: string,"month"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "ai_usage_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "companies"
      referencedColumns: ["id"]
    }
                  ]
                },"audit_log": {
                  Row: {
                    "action": string,"actor_id": string | null,"actor_type": string,"after": Json | null,"before": Json | null,"company_id": string,"created_at": string,"id": string,"subject_id": string | null,"subject_type": string,"undo": Json | null
                  }
                  ComputedFields: never
                  Insert: {
                    "action": string,"actor_id"?: string | null,"actor_type": string,"after"?: Json | null,"before"?: Json | null,"company_id": string,"created_at"?: string,"id"?: string,"subject_id"?: string | null,"subject_type": string,"undo"?: Json | null
                  }
                  Update: {
                    "action"?: string,"actor_id"?: string | null,"actor_type"?: string,"after"?: Json | null,"before"?: Json | null,"company_id"?: string,"created_at"?: string,"id"?: string,"subject_id"?: string | null,"subject_type"?: string,"undo"?: Json | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "audit_log_actor_id_fkey"
      columns: ["actor_id"]
isOneToOne: false
      referencedRelation: "users"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "audit_log_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "companies"
      referencedColumns: ["id"]
    }
                  ]
                },"automation_settings": {
                  Row: {
                    "company_id": string,"created_at": string,"id": string,"mode": string,"rule_key": string,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "company_id": string,"created_at"?: string,"id"?: string,"mode": string,"rule_key": string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "company_id"?: string,"created_at"?: string,"id"?: string,"mode"?: string,"rule_key"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "automation_settings_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "companies"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "automation_settings_updated_by_fkey"
      columns: ["updated_by"]
isOneToOne: false
      referencedRelation: "users"
      referencedColumns: ["id"]
    }
                  ]
                },"automation_test_pings": {
                  Row: {
                    "company_id": string,"created_at": string,"created_by": string | null,"id": string,"note": string
                  }
                  ComputedFields: never
                  Insert: {
                    "company_id": string,"created_at"?: string,"created_by"?: string | null,"id"?: string,"note"?: string
                  }
                  Update: {
                    "company_id"?: string,"created_at"?: string,"created_by"?: string | null,"id"?: string,"note"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "automation_test_pings_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "companies"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "automation_test_pings_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "users"
      referencedColumns: ["id"]
    }
                  ]
                },"billing_events": {
                  Row: {
                    "applied": boolean,"event_id": string,"event_type": string,"note": string | null,"occurred_at": string,"paddle_customer_id": string | null,"paddle_subscription_id": string | null,"payload": NonNullable<Json>,"raw_body": string,"received_at": string,"signature": string
                  }
                  ComputedFields: never
                  Insert: {
                    "applied"?: boolean,"event_id": string,"event_type": string,"note"?: string | null,"occurred_at": string,"paddle_customer_id"?: string | null,"paddle_subscription_id"?: string | null,"payload": NonNullable<Json>,"raw_body": string,"received_at"?: string,"signature": string
                  }
                  Update: {
                    "applied"?: boolean,"event_id"?: string,"event_type"?: string,"note"?: string | null,"occurred_at"?: string,"paddle_customer_id"?: string | null,"paddle_subscription_id"?: string | null,"payload"?: NonNullable<Json>,"raw_body"?: string,"received_at"?: string,"signature"?: string
                  }
                  Relationships: [
                    
                  ]
                },"check_calls": {
                  Row: {
                    "at": string,"company_id": string,"created_at": string,"id": string,"lat": number | null,"lng": number | null,"load_id": string,"location": string,"note": string | null,"recorded_by": string | null,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "at"?: string,"company_id": string,"created_at"?: string,"id"?: string,"lat"?: number | null,"lng"?: number | null,"load_id": string,"location": string,"note"?: string | null,"recorded_by"?: string | null,"updated_at"?: string
                  }
                  Update: {
                    "at"?: string,"company_id"?: string,"created_at"?: string,"id"?: string,"lat"?: number | null,"lng"?: number | null,"load_id"?: string,"location"?: string,"note"?: string | null,"recorded_by"?: string | null,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "check_calls_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "companies"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "check_calls_company_id_load_id_fkey"
      columns: ["company_id","load_id"]
isOneToOne: false
      referencedRelation: "loads"
      referencedColumns: ["company_id","id"]
    },{
      foreignKeyName: "check_calls_recorded_by_fkey"
      columns: ["recorded_by"]
isOneToOne: false
      referencedRelation: "users"
      referencedColumns: ["id"]
    }
                  ]
                },"companies": {
                  Row: {
                    "address": string | null,"archived_at": string | null,"auto_arrive": boolean,"company_id": string,"created_at": string,"default_payment_terms_days": number,"dot_number": string | null,"driver_pay_cents_per_mile": number,"fuel_cents_per_mile": number,"id": string,"invoice_requires": (string)[],"mc_number": string | null,"name": string,"pay_percent_base": string,"settlement_approvers": string,"tax_enabled": boolean,"tax_inclusive": boolean,"tax_name": string,"tax_rate_bp": number,"timezone": string,"updated_at": string,"week_closes_at_hour": number,"week_ends_on": number,"weekly_digest": boolean,"weekly_digest_sent_for": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "address"?: string | null,"archived_at"?: string | null,"auto_arrive"?: boolean,"company_id"?: never,"created_at"?: string,"default_payment_terms_days"?: number,"dot_number"?: string | null,"driver_pay_cents_per_mile"?: number,"fuel_cents_per_mile"?: number,"id"?: string,"invoice_requires"?: (string)[],"mc_number"?: string | null,"name": string,"pay_percent_base"?: string,"settlement_approvers"?: string,"tax_enabled"?: boolean,"tax_inclusive"?: boolean,"tax_name"?: string,"tax_rate_bp"?: number,"timezone"?: string,"updated_at"?: string,"week_closes_at_hour"?: number,"week_ends_on"?: number,"weekly_digest"?: boolean,"weekly_digest_sent_for"?: string | null
                  }
                  Update: {
                    "address"?: string | null,"archived_at"?: string | null,"auto_arrive"?: boolean,"company_id"?: never,"created_at"?: string,"default_payment_terms_days"?: number,"dot_number"?: string | null,"driver_pay_cents_per_mile"?: number,"fuel_cents_per_mile"?: number,"id"?: string,"invoice_requires"?: (string)[],"mc_number"?: string | null,"name"?: string,"pay_percent_base"?: string,"settlement_approvers"?: string,"tax_enabled"?: boolean,"tax_inclusive"?: boolean,"tax_name"?: string,"tax_rate_bp"?: number,"timezone"?: string,"updated_at"?: string,"week_closes_at_hour"?: number,"week_ends_on"?: number,"weekly_digest"?: boolean,"weekly_digest_sent_for"?: string | null
                  }
                  Relationships: [
                    
                  ]
                },"compliance_documents": {
                  Row: {
                    "company_id": string,"created_at": string,"driver_id": string | null,"expires_on": string | null,"file_id": string | null,"id": string,"kind": Database["public"]['Enums']["compliance_kind"],"note": string | null,"subject_id": string | null,"subject_type": string | null,"trailer_id": string | null,"truck_id": string | null,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "company_id": string,"created_at"?: string,"driver_id"?: string | null,"expires_on"?: string | null,"file_id"?: string | null,"id"?: string,"kind": Database["public"]['Enums']["compliance_kind"],"note"?: string | null,"subject_id"?: never,"subject_type"?: never,"trailer_id"?: string | null,"truck_id"?: string | null,"updated_at"?: string
                  }
                  Update: {
                    "company_id"?: string,"created_at"?: string,"driver_id"?: string | null,"expires_on"?: string | null,"file_id"?: string | null,"id"?: string,"kind"?: Database["public"]['Enums']["compliance_kind"],"note"?: string | null,"subject_id"?: never,"subject_type"?: never,"trailer_id"?: string | null,"truck_id"?: string | null,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "compliance_documents_company_id_driver_id_fkey"
      columns: ["company_id","driver_id"]
isOneToOne: false
      referencedRelation: "drivers"
      referencedColumns: ["company_id","id"]
    },{
      foreignKeyName: "compliance_documents_company_id_file_id_fkey"
      columns: ["company_id","file_id"]
isOneToOne: false
      referencedRelation: "files"
      referencedColumns: ["company_id","id"]
    },{
      foreignKeyName: "compliance_documents_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "companies"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "compliance_documents_company_id_trailer_id_fkey"
      columns: ["company_id","trailer_id"]
isOneToOne: false
      referencedRelation: "trailers"
      referencedColumns: ["company_id","id"]
    },{
      foreignKeyName: "compliance_documents_company_id_truck_id_fkey"
      columns: ["company_id","truck_id"]
isOneToOne: false
      referencedRelation: "trucks"
      referencedColumns: ["company_id","id"]
    }
                  ]
                },"customer_contacts": {
                  Row: {
                    "company_id": string,"created_at": string,"customer_id": string,"email": string | null,"id": string,"name": string,"phone": string | null,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "company_id": string,"created_at"?: string,"customer_id": string,"email"?: string | null,"id"?: string,"name": string,"phone"?: string | null,"updated_at"?: string
                  }
                  Update: {
                    "company_id"?: string,"created_at"?: string,"customer_id"?: string,"email"?: string | null,"id"?: string,"name"?: string,"phone"?: string | null,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "customer_contacts_company_id_customer_id_fkey"
      columns: ["company_id","customer_id"]
isOneToOne: false
      referencedRelation: "customers"
      referencedColumns: ["company_id","id"]
    },{
      foreignKeyName: "customer_contacts_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "companies"
      referencedColumns: ["id"]
    }
                  ]
                },"customers": {
                  Row: {
                    "archived_at": string | null,"billing_email": string | null,"company_id": string,"created_at": string,"id": string,"mc_number": string | null,"name": string,"payment_terms_days": number | null,"send_mode": Database["public"]['Enums']["invoice_send_mode"],"type": Database["public"]['Enums']["customer_type"],"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "archived_at"?: string | null,"billing_email"?: string | null,"company_id": string,"created_at"?: string,"id"?: string,"mc_number"?: string | null,"name": string,"payment_terms_days"?: number | null,"send_mode"?: Database["public"]['Enums']["invoice_send_mode"],"type"?: Database["public"]['Enums']["customer_type"],"updated_at"?: string
                  }
                  Update: {
                    "archived_at"?: string | null,"billing_email"?: string | null,"company_id"?: string,"created_at"?: string,"id"?: string,"mc_number"?: string | null,"name"?: string,"payment_terms_days"?: number | null,"send_mode"?: Database["public"]['Enums']["invoice_send_mode"],"type"?: Database["public"]['Enums']["customer_type"],"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "customers_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "companies"
      referencedColumns: ["id"]
    }
                  ]
                },"documents": {
                  Row: {
                    "company_id": string,"corrections": Json | null,"created_at": string,"extracted": Json | null,"extracted_at": string | null,"extracted_by": string | null,"extraction_error": string | null,"extraction_status": Database["public"]['Enums']["extraction_status"],"file_id": string,"id": string,"kind": Database["public"]['Enums']["document_kind"],"load_id": string | null,"retake": string | null,"stop_id": string | null,"updated_at": string,"uploaded_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "company_id": string,"corrections"?: Json | null,"created_at"?: string,"extracted"?: Json | null,"extracted_at"?: string | null,"extracted_by"?: string | null,"extraction_error"?: string | null,"extraction_status"?: Database["public"]['Enums']["extraction_status"],"file_id": string,"id"?: string,"kind": Database["public"]['Enums']["document_kind"],"load_id"?: string | null,"retake"?: string | null,"stop_id"?: string | null,"updated_at"?: string,"uploaded_by"?: string | null
                  }
                  Update: {
                    "company_id"?: string,"corrections"?: Json | null,"created_at"?: string,"extracted"?: Json | null,"extracted_at"?: string | null,"extracted_by"?: string | null,"extraction_error"?: string | null,"extraction_status"?: Database["public"]['Enums']["extraction_status"],"file_id"?: string,"id"?: string,"kind"?: Database["public"]['Enums']["document_kind"],"load_id"?: string | null,"retake"?: string | null,"stop_id"?: string | null,"updated_at"?: string,"uploaded_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "documents_company_id_file_id_fkey"
      columns: ["company_id","file_id"]
isOneToOne: false
      referencedRelation: "files"
      referencedColumns: ["company_id","id"]
    },{
      foreignKeyName: "documents_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "companies"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "documents_company_id_load_id_fkey"
      columns: ["company_id","load_id"]
isOneToOne: false
      referencedRelation: "loads"
      referencedColumns: ["company_id","id"]
    },{
      foreignKeyName: "documents_company_id_stop_id_fkey"
      columns: ["company_id","stop_id"]
isOneToOne: false
      referencedRelation: "load_stops"
      referencedColumns: ["company_id","id"]
    },{
      foreignKeyName: "documents_uploaded_by_fkey"
      columns: ["uploaded_by"]
isOneToOne: false
      referencedRelation: "users"
      referencedColumns: ["id"]
    }
                  ]
                },"driver_advances": {
                  Row: {
                    "amount_cents": number,"company_id": string,"created_at": string,"created_by": string | null,"driver_id": string,"id": string,"note": string | null,"paid_on": string,"settlement_id": string | null,"updated_at": string,"void_reason": string | null,"voided_at": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "amount_cents": number,"company_id": string,"created_at"?: string,"created_by"?: string | null,"driver_id": string,"id"?: string,"note"?: string | null,"paid_on"?: string,"settlement_id"?: string | null,"updated_at"?: string,"void_reason"?: string | null,"voided_at"?: string | null
                  }
                  Update: {
                    "amount_cents"?: number,"company_id"?: string,"created_at"?: string,"created_by"?: string | null,"driver_id"?: string,"id"?: string,"note"?: string | null,"paid_on"?: string,"settlement_id"?: string | null,"updated_at"?: string,"void_reason"?: string | null,"voided_at"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "driver_advances_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "companies"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "driver_advances_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "users"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "driver_advances_driver_fkey"
      columns: ["company_id","driver_id"]
isOneToOne: false
      referencedRelation: "drivers"
      referencedColumns: ["company_id","id"]
    },{
      foreignKeyName: "driver_advances_settlement_fkey"
      columns: ["company_id","settlement_id"]
isOneToOne: false
      referencedRelation: "settlements"
      referencedColumns: ["company_id","id"]
    }
                  ]
                },"driver_facts": {
                  Row: {
                    "applied_at": string | null,"company_id": string,"created_at": string,"driver_id": string,"happened_at": string,"id": string,"kind": Database["public"]['Enums']["driver_fact_kind"],"load_id": string | null,"payload": NonNullable<Json>,"received_at": string,"refused": string | null,"stop_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "applied_at"?: string | null,"company_id": string,"created_at"?: string,"driver_id": string,"happened_at": string,"id": string,"kind": Database["public"]['Enums']["driver_fact_kind"],"load_id"?: string | null,"payload"?: NonNullable<Json>,"received_at"?: string,"refused"?: string | null,"stop_id"?: string | null
                  }
                  Update: {
                    "applied_at"?: string | null,"company_id"?: string,"created_at"?: string,"driver_id"?: string,"happened_at"?: string,"id"?: string,"kind"?: Database["public"]['Enums']["driver_fact_kind"],"load_id"?: string | null,"payload"?: NonNullable<Json>,"received_at"?: string,"refused"?: string | null,"stop_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "driver_facts_company_id_driver_id_fkey"
      columns: ["company_id","driver_id"]
isOneToOne: false
      referencedRelation: "drivers"
      referencedColumns: ["company_id","id"]
    },{
      foreignKeyName: "driver_facts_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "companies"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "driver_facts_company_id_load_id_fkey"
      columns: ["company_id","load_id"]
isOneToOne: false
      referencedRelation: "loads"
      referencedColumns: ["company_id","id"]
    },{
      foreignKeyName: "driver_facts_company_id_stop_id_fkey"
      columns: ["company_id","stop_id"]
isOneToOne: false
      referencedRelation: "load_stops"
      referencedColumns: ["company_id","id"]
    }
                  ]
                },"driver_positions": {
                  Row: {
                    "accuracy_m": number | null,"at": string,"company_id": string,"created_at": string,"driver_id": string,"heading_deg": number | null,"id": string,"lat": number,"lng": number,"load_id": string | null,"source": string,"speed_mps": number | null
                  }
                  ComputedFields: never
                  Insert: {
                    "accuracy_m"?: number | null,"at": string,"company_id": string,"created_at"?: string,"driver_id": string,"heading_deg"?: number | null,"id"?: string,"lat": number,"lng": number,"load_id"?: string | null,"source"?: string,"speed_mps"?: number | null
                  }
                  Update: {
                    "accuracy_m"?: number | null,"at"?: string,"company_id"?: string,"created_at"?: string,"driver_id"?: string,"heading_deg"?: number | null,"id"?: string,"lat"?: number,"lng"?: number,"load_id"?: string | null,"source"?: string,"speed_mps"?: number | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "driver_positions_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "companies"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "driver_positions_driver_fkey"
      columns: ["company_id","driver_id"]
isOneToOne: false
      referencedRelation: "drivers"
      referencedColumns: ["company_id","id"]
    },{
      foreignKeyName: "driver_positions_load_fkey"
      columns: ["company_id","load_id"]
isOneToOne: false
      referencedRelation: "loads"
      referencedColumns: ["company_id","id"]
    }
                  ]
                },"drivers": {
                  Row: {
                    "archived_at": string | null,"company_id": string,"created_at": string,"home_location": string | null,"id": string,"name": string,"phone": string | null,"status": Database["public"]['Enums']["driver_status"],"type": Database["public"]['Enums']["driver_type"],"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "archived_at"?: string | null,"company_id": string,"created_at"?: string,"home_location"?: string | null,"id"?: string,"name": string,"phone"?: string | null,"status"?: Database["public"]['Enums']["driver_status"],"type"?: Database["public"]['Enums']["driver_type"],"updated_at"?: string
                  }
                  Update: {
                    "archived_at"?: string | null,"company_id"?: string,"created_at"?: string,"home_location"?: string | null,"id"?: string,"name"?: string,"phone"?: string | null,"status"?: Database["public"]['Enums']["driver_status"],"type"?: Database["public"]['Enums']["driver_type"],"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "drivers_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "companies"
      referencedColumns: ["id"]
    }
                  ]
                },"events": {
                  Row: {
                    "actor_id": string | null,"actor_type": string,"company_id": string,"id": string,"job_queued": boolean,"occurred_at": string,"payload": NonNullable<Json>,"processed_at": string | null,"subject_id": string | null,"subject_type": string,"type": string
                  }
                  ComputedFields: never
                  Insert: {
                    "actor_id"?: string | null,"actor_type"?: string,"company_id": string,"id"?: string,"job_queued"?: boolean,"occurred_at"?: string,"payload"?: NonNullable<Json>,"processed_at"?: string | null,"subject_id"?: string | null,"subject_type": string,"type": string
                  }
                  Update: {
                    "actor_id"?: string | null,"actor_type"?: string,"company_id"?: string,"id"?: string,"job_queued"?: boolean,"occurred_at"?: string,"payload"?: NonNullable<Json>,"processed_at"?: string | null,"subject_id"?: string | null,"subject_type"?: string,"type"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "events_actor_id_fkey"
      columns: ["actor_id"]
isOneToOne: false
      referencedRelation: "users"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "events_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "companies"
      referencedColumns: ["id"]
    }
                  ]
                },"expenses": {
                  Row: {
                    "amount_cents": number,"category": Database["public"]['Enums']["expense_category"],"company_id": string,"created_at": string,"created_by": string | null,"deduct_driver": boolean,"document_id": string | null,"driver_id": string | null,"id": string,"load_id": string | null,"note": string | null,"reimburse_driver": boolean,"settlement_id": string | null,"spent_on": string,"truck_id": string | null,"updated_at": string,"vendor": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "amount_cents": number,"category"?: Database["public"]['Enums']["expense_category"],"company_id": string,"created_at"?: string,"created_by"?: string | null,"deduct_driver"?: boolean,"document_id"?: string | null,"driver_id"?: string | null,"id"?: string,"load_id"?: string | null,"note"?: string | null,"reimburse_driver"?: boolean,"settlement_id"?: string | null,"spent_on"?: string,"truck_id"?: string | null,"updated_at"?: string,"vendor"?: string | null
                  }
                  Update: {
                    "amount_cents"?: number,"category"?: Database["public"]['Enums']["expense_category"],"company_id"?: string,"created_at"?: string,"created_by"?: string | null,"deduct_driver"?: boolean,"document_id"?: string | null,"driver_id"?: string | null,"id"?: string,"load_id"?: string | null,"note"?: string | null,"reimburse_driver"?: boolean,"settlement_id"?: string | null,"spent_on"?: string,"truck_id"?: string | null,"updated_at"?: string,"vendor"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "expenses_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "companies"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "expenses_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "users"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "expenses_document_fkey"
      columns: ["company_id","document_id"]
isOneToOne: false
      referencedRelation: "documents"
      referencedColumns: ["company_id","id"]
    },{
      foreignKeyName: "expenses_driver_fkey"
      columns: ["company_id","driver_id"]
isOneToOne: false
      referencedRelation: "drivers"
      referencedColumns: ["company_id","id"]
    },{
      foreignKeyName: "expenses_load_fkey"
      columns: ["company_id","load_id"]
isOneToOne: false
      referencedRelation: "loads"
      referencedColumns: ["company_id","id"]
    },{
      foreignKeyName: "expenses_settlement_fkey"
      columns: ["company_id","settlement_id"]
isOneToOne: false
      referencedRelation: "settlements"
      referencedColumns: ["company_id","id"]
    },{
      foreignKeyName: "expenses_truck_fkey"
      columns: ["company_id","truck_id"]
isOneToOne: false
      referencedRelation: "trucks"
      referencedColumns: ["company_id","id"]
    }
                  ]
                },"facilities": {
                  Row: {
                    "address": string,"archived_at": string | null,"company_id": string,"created_at": string,"detention_free_minutes": number,"geocode_status": Database["public"]['Enums']["geocode_status"],"geocoded_at": string | null,"id": string,"lat": number | null,"lng": number | null,"name": string,"notes": string | null,"timezone": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "address": string,"archived_at"?: string | null,"company_id": string,"created_at"?: string,"detention_free_minutes"?: number,"geocode_status"?: Database["public"]['Enums']["geocode_status"],"geocoded_at"?: string | null,"id"?: string,"lat"?: number | null,"lng"?: number | null,"name": string,"notes"?: string | null,"timezone"?: string,"updated_at"?: string
                  }
                  Update: {
                    "address"?: string,"archived_at"?: string | null,"company_id"?: string,"created_at"?: string,"detention_free_minutes"?: number,"geocode_status"?: Database["public"]['Enums']["geocode_status"],"geocoded_at"?: string | null,"id"?: string,"lat"?: number | null,"lng"?: number | null,"name"?: string,"notes"?: string | null,"timezone"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "facilities_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "companies"
      referencedColumns: ["id"]
    }
                  ]
                },"factoring_companies": {
                  Row: {
                    "advance_rate_bp": number,"archived_at": string | null,"company_id": string,"created_at": string,"fee_rate_bp": number,"id": string,"name": string,"notes": string | null,"submission_email": string | null,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "advance_rate_bp"?: number,"archived_at"?: string | null,"company_id": string,"created_at"?: string,"fee_rate_bp"?: number,"id"?: string,"name": string,"notes"?: string | null,"submission_email"?: string | null,"updated_at"?: string
                  }
                  Update: {
                    "advance_rate_bp"?: number,"archived_at"?: string | null,"company_id"?: string,"created_at"?: string,"fee_rate_bp"?: number,"id"?: string,"name"?: string,"notes"?: string | null,"submission_email"?: string | null,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "factoring_companies_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "companies"
      referencedColumns: ["id"]
    }
                  ]
                },"factoring_submissions": {
                  Row: {
                    "advance_cents": number,"advanced_at": string | null,"company_id": string,"created_at": string,"factoring_company_id": string,"fee_cents": number,"id": string,"invoice_id": string,"note": string | null,"released_at": string | null,"reserve_cents": number,"status": Database["public"]['Enums']["factoring_status"],"submitted_at": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "advance_cents"?: number,"advanced_at"?: string | null,"company_id": string,"created_at"?: string,"factoring_company_id": string,"fee_cents"?: number,"id"?: string,"invoice_id": string,"note"?: string | null,"released_at"?: string | null,"reserve_cents"?: number,"status"?: Database["public"]['Enums']["factoring_status"],"submitted_at"?: string,"updated_at"?: string
                  }
                  Update: {
                    "advance_cents"?: number,"advanced_at"?: string | null,"company_id"?: string,"created_at"?: string,"factoring_company_id"?: string,"fee_cents"?: number,"id"?: string,"invoice_id"?: string,"note"?: string | null,"released_at"?: string | null,"reserve_cents"?: number,"status"?: Database["public"]['Enums']["factoring_status"],"submitted_at"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "factoring_submissions_company_id_factoring_company_id_fkey"
      columns: ["company_id","factoring_company_id"]
isOneToOne: false
      referencedRelation: "factoring_companies"
      referencedColumns: ["company_id","id"]
    },{
      foreignKeyName: "factoring_submissions_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "companies"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "factoring_submissions_company_id_invoice_id_fkey"
      columns: ["company_id","invoice_id"]
isOneToOne: true
      referencedRelation: "invoices"
      referencedColumns: ["company_id","id"]
    }
                  ]
                },"files": {
                  Row: {
                    "company_id": string,"created_at": string,"id": string,"mime": string,"sha256": string | null,"size_bytes": number,"storage_path": string,"uploaded_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "company_id": string,"created_at"?: string,"id"?: string,"mime": string,"sha256"?: string | null,"size_bytes": number,"storage_path": string,"uploaded_by"?: string | null
                  }
                  Update: {
                    "company_id"?: string,"created_at"?: string,"id"?: string,"mime"?: string,"sha256"?: string | null,"size_bytes"?: number,"storage_path"?: string,"uploaded_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "files_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "companies"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "files_uploaded_by_fkey"
      columns: ["uploaded_by"]
isOneToOne: false
      referencedRelation: "users"
      referencedColumns: ["id"]
    }
                  ]
                },"fmcsa_carriers": {
                  Row: {
                    "city": string | null,"dba_name": string | null,"dot_number": string,"entity_type": string | null,"legal_name": string,"mc_number": string | null,"operating_status": string | null,"refreshed_at": string,"state": string | null,"street": string | null,"zip": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "city"?: string | null,"dba_name"?: string | null,"dot_number": string,"entity_type"?: string | null,"legal_name": string,"mc_number"?: string | null,"operating_status"?: string | null,"refreshed_at"?: string,"state"?: string | null,"street"?: string | null,"zip"?: string | null
                  }
                  Update: {
                    "city"?: string | null,"dba_name"?: string | null,"dot_number"?: string,"entity_type"?: string | null,"legal_name"?: string,"mc_number"?: string | null,"operating_status"?: string | null,"refreshed_at"?: string,"state"?: string | null,"street"?: string | null,"zip"?: string | null
                  }
                  Relationships: [
                    
                  ]
                },"fuel_purchases": {
                  Row: {
                    "amount_cents": number,"bought_on": string,"card_unit": string | null,"company_id": string,"created_at": string,"created_by": string | null,"document_id": string | null,"driver_id": string | null,"gallons": number,"id": string,"load_id": string | null,"reference": string | null,"source": Database["public"]['Enums']["fuel_source"],"state": string,"truck_id": string | null,"updated_at": string,"vendor": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "amount_cents": number,"bought_on": string,"card_unit"?: string | null,"company_id": string,"created_at"?: string,"created_by"?: string | null,"document_id"?: string | null,"driver_id"?: string | null,"gallons": number,"id"?: string,"load_id"?: string | null,"reference"?: string | null,"source"?: Database["public"]['Enums']["fuel_source"],"state": string,"truck_id"?: string | null,"updated_at"?: string,"vendor"?: string | null
                  }
                  Update: {
                    "amount_cents"?: number,"bought_on"?: string,"card_unit"?: string | null,"company_id"?: string,"created_at"?: string,"created_by"?: string | null,"document_id"?: string | null,"driver_id"?: string | null,"gallons"?: number,"id"?: string,"load_id"?: string | null,"reference"?: string | null,"source"?: Database["public"]['Enums']["fuel_source"],"state"?: string,"truck_id"?: string | null,"updated_at"?: string,"vendor"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "fuel_purchases_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "companies"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "fuel_purchases_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "users"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "fuel_purchases_document_fkey"
      columns: ["company_id","document_id"]
isOneToOne: false
      referencedRelation: "documents"
      referencedColumns: ["company_id","id"]
    },{
      foreignKeyName: "fuel_purchases_driver_fkey"
      columns: ["company_id","driver_id"]
isOneToOne: false
      referencedRelation: "drivers"
      referencedColumns: ["company_id","id"]
    },{
      foreignKeyName: "fuel_purchases_load_fkey"
      columns: ["company_id","load_id"]
isOneToOne: false
      referencedRelation: "loads"
      referencedColumns: ["company_id","id"]
    },{
      foreignKeyName: "fuel_purchases_truck_fkey"
      columns: ["company_id","truck_id"]
isOneToOne: false
      referencedRelation: "trucks"
      referencedColumns: ["company_id","id"]
    }
                  ]
                },"ifta_reports": {
                  Row: {
                    "built_at": string,"company_id": string,"created_at": string,"filed_at": string | null,"fleet_mpg": number,"id": string,"lines": NonNullable<Json>,"net_tax_cents": number,"note": string | null,"quarter": number,"status": Database["public"]['Enums']["ifta_status"],"total_gallons": number,"total_miles": number,"updated_at": string,"year": number
                  }
                  ComputedFields: never
                  Insert: {
                    "built_at"?: string,"company_id": string,"created_at"?: string,"filed_at"?: string | null,"fleet_mpg"?: number,"id"?: string,"lines"?: NonNullable<Json>,"net_tax_cents"?: number,"note"?: string | null,"quarter": number,"status"?: Database["public"]['Enums']["ifta_status"],"total_gallons"?: number,"total_miles"?: number,"updated_at"?: string,"year": number
                  }
                  Update: {
                    "built_at"?: string,"company_id"?: string,"created_at"?: string,"filed_at"?: string | null,"fleet_mpg"?: number,"id"?: string,"lines"?: NonNullable<Json>,"net_tax_cents"?: number,"note"?: string | null,"quarter"?: number,"status"?: Database["public"]['Enums']["ifta_status"],"total_gallons"?: number,"total_miles"?: number,"updated_at"?: string,"year"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "ifta_reports_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "companies"
      referencedColumns: ["id"]
    }
                  ]
                },"ifta_tax_rates": {
                  Row: {
                    "quarter": number,"rate": number,"refreshed_at": string,"source": string | null,"state": string,"year": number
                  }
                  ComputedFields: never
                  Insert: {
                    "quarter": number,"rate": number,"refreshed_at"?: string,"source"?: string | null,"state": string,"year": number
                  }
                  Update: {
                    "quarter"?: number,"rate"?: number,"refreshed_at"?: string,"source"?: string | null,"state"?: string,"year"?: number
                  }
                  Relationships: [
                    
                  ]
                },"import_mappings": {
                  Row: {
                    "columns": NonNullable<Json>,"company_id": string,"created_at": string,"created_by": string | null,"id": string,"kind": Database["public"]['Enums']["import_kind"],"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "columns"?: NonNullable<Json>,"company_id": string,"created_at"?: string,"created_by"?: string | null,"id"?: string,"kind": Database["public"]['Enums']["import_kind"],"updated_at"?: string
                  }
                  Update: {
                    "columns"?: NonNullable<Json>,"company_id"?: string,"created_at"?: string,"created_by"?: string | null,"id"?: string,"kind"?: Database["public"]['Enums']["import_kind"],"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "import_mappings_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "companies"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "import_mappings_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "users"
      referencedColumns: ["id"]
    }
                  ]
                },"invitations": {
                  Row: {
                    "accepted_at": string | null,"accepted_by": string | null,"company_id": string,"created_at": string,"driver_id": string | null,"email": string,"expires_at": string,"id": string,"invited_by": string | null,"role": Database["public"]['Enums']["user_role"],"status": Database["public"]['Enums']["invitation_status"],"token": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "accepted_at"?: string | null,"accepted_by"?: string | null,"company_id": string,"created_at"?: string,"driver_id"?: string | null,"email": string,"expires_at": string,"id"?: string,"invited_by"?: string | null,"role": Database["public"]['Enums']["user_role"],"status"?: Database["public"]['Enums']["invitation_status"],"token": string,"updated_at"?: string
                  }
                  Update: {
                    "accepted_at"?: string | null,"accepted_by"?: string | null,"company_id"?: string,"created_at"?: string,"driver_id"?: string | null,"email"?: string,"expires_at"?: string,"id"?: string,"invited_by"?: string | null,"role"?: Database["public"]['Enums']["user_role"],"status"?: Database["public"]['Enums']["invitation_status"],"token"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "invitations_accepted_by_fkey"
      columns: ["accepted_by"]
isOneToOne: false
      referencedRelation: "users"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "invitations_company_id_driver_id_fkey"
      columns: ["company_id","driver_id"]
isOneToOne: false
      referencedRelation: "drivers"
      referencedColumns: ["company_id","id"]
    },{
      foreignKeyName: "invitations_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "companies"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "invitations_invited_by_fkey"
      columns: ["invited_by"]
isOneToOne: false
      referencedRelation: "users"
      referencedColumns: ["id"]
    }
                  ]
                },"invoice_lines": {
                  Row: {
                    "amount_cents": number,"company_id": string,"created_at": string,"description": string,"id": string,"invoice_id": string,"kind": Database["public"]['Enums']["charge_kind"],"load_charge_id": string | null,"load_id": string | null,"seq": number
                  }
                  ComputedFields: never
                  Insert: {
                    "amount_cents": number,"company_id": string,"created_at"?: string,"description": string,"id"?: string,"invoice_id": string,"kind"?: Database["public"]['Enums']["charge_kind"],"load_charge_id"?: string | null,"load_id"?: string | null,"seq"?: number
                  }
                  Update: {
                    "amount_cents"?: number,"company_id"?: string,"created_at"?: string,"description"?: string,"id"?: string,"invoice_id"?: string,"kind"?: Database["public"]['Enums']["charge_kind"],"load_charge_id"?: string | null,"load_id"?: string | null,"seq"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "invoice_lines_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "companies"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "invoice_lines_company_id_invoice_id_fkey"
      columns: ["company_id","invoice_id"]
isOneToOne: false
      referencedRelation: "invoices"
      referencedColumns: ["company_id","id"]
    },{
      foreignKeyName: "invoice_lines_company_id_load_charge_id_fkey"
      columns: ["company_id","load_charge_id"]
isOneToOne: false
      referencedRelation: "load_charges"
      referencedColumns: ["company_id","id"]
    },{
      foreignKeyName: "invoice_lines_company_id_load_id_fkey"
      columns: ["company_id","load_id"]
isOneToOne: false
      referencedRelation: "loads"
      referencedColumns: ["company_id","id"]
    }
                  ]
                },"invoices": {
                  Row: {
                    "blocked_reason": string | null,"company_id": string,"created_at": string,"customer_id": string | null,"due_on": string,"factoring_company_id": string | null,"id": string,"invoice_number": string,"issued_on": string,"notes": string | null,"packet_built_at": string | null,"packet_contents": Json | null,"packet_file_id": string | null,"sent_at": string | null,"sent_by": string | null,"sent_to": string | null,"status": Database["public"]['Enums']["invoice_status"],"subtotal_cents": number,"tax_cents": number,"total_cents": number,"updated_at": string,"void_reason": string | null,"voided_at": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "blocked_reason"?: string | null,"company_id": string,"created_at"?: string,"customer_id"?: string | null,"due_on": string,"factoring_company_id"?: string | null,"id"?: string,"invoice_number": string,"issued_on"?: string,"notes"?: string | null,"packet_built_at"?: string | null,"packet_contents"?: Json | null,"packet_file_id"?: string | null,"sent_at"?: string | null,"sent_by"?: string | null,"sent_to"?: string | null,"status"?: Database["public"]['Enums']["invoice_status"],"subtotal_cents"?: number,"tax_cents"?: number,"total_cents"?: number,"updated_at"?: string,"void_reason"?: string | null,"voided_at"?: string | null
                  }
                  Update: {
                    "blocked_reason"?: string | null,"company_id"?: string,"created_at"?: string,"customer_id"?: string | null,"due_on"?: string,"factoring_company_id"?: string | null,"id"?: string,"invoice_number"?: string,"issued_on"?: string,"notes"?: string | null,"packet_built_at"?: string | null,"packet_contents"?: Json | null,"packet_file_id"?: string | null,"sent_at"?: string | null,"sent_by"?: string | null,"sent_to"?: string | null,"status"?: Database["public"]['Enums']["invoice_status"],"subtotal_cents"?: number,"tax_cents"?: number,"total_cents"?: number,"updated_at"?: string,"void_reason"?: string | null,"voided_at"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "invoices_company_id_customer_id_fkey"
      columns: ["company_id","customer_id"]
isOneToOne: false
      referencedRelation: "customers"
      referencedColumns: ["company_id","id"]
    },{
      foreignKeyName: "invoices_company_id_factoring_company_id_fkey"
      columns: ["company_id","factoring_company_id"]
isOneToOne: false
      referencedRelation: "factoring_companies"
      referencedColumns: ["company_id","id"]
    },{
      foreignKeyName: "invoices_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "companies"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "invoices_company_id_packet_file_id_fkey"
      columns: ["company_id","packet_file_id"]
isOneToOne: false
      referencedRelation: "files"
      referencedColumns: ["company_id","id"]
    }
                  ]
                },"load_charges": {
                  Row: {
                    "amount_cents": number,"bill_customer": boolean,"company_id": string,"created_at": string,"description": string | null,"id": string,"kind": Database["public"]['Enums']["charge_kind"],"load_id": string,"pay_driver": boolean,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "amount_cents": number,"bill_customer"?: boolean,"company_id": string,"created_at"?: string,"description"?: string | null,"id"?: string,"kind": Database["public"]['Enums']["charge_kind"],"load_id": string,"pay_driver"?: boolean,"updated_at"?: string
                  }
                  Update: {
                    "amount_cents"?: number,"bill_customer"?: boolean,"company_id"?: string,"created_at"?: string,"description"?: string | null,"id"?: string,"kind"?: Database["public"]['Enums']["charge_kind"],"load_id"?: string,"pay_driver"?: boolean,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "load_charges_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "companies"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "load_charges_company_id_load_id_fkey"
      columns: ["company_id","load_id"]
isOneToOne: false
      referencedRelation: "loads"
      referencedColumns: ["company_id","id"]
    }
                  ]
                },"load_state_miles": {
                  Row: {
                    "company_id": string,"created_at": string,"id": string,"load_id": string,"miles": number,"state": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "company_id": string,"created_at"?: string,"id"?: string,"load_id": string,"miles": number,"state": string,"updated_at"?: string
                  }
                  Update: {
                    "company_id"?: string,"created_at"?: string,"id"?: string,"load_id"?: string,"miles"?: number,"state"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "load_state_miles_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "companies"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "load_state_miles_company_id_load_id_fkey"
      columns: ["company_id","load_id"]
isOneToOne: false
      referencedRelation: "loads"
      referencedColumns: ["company_id","id"]
    }
                  ]
                },"load_stops": {
                  Row: {
                    "appt_end": string | null,"appt_start": string | null,"arrived_at": string | null,"company_id": string,"created_at": string,"departed_at": string | null,"facility_id": string | null,"id": string,"load_id": string,"notes": string | null,"reference": string | null,"seq": number,"timezone": string,"type": Database["public"]['Enums']["stop_type"],"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "appt_end"?: string | null,"appt_start"?: string | null,"arrived_at"?: string | null,"company_id": string,"created_at"?: string,"departed_at"?: string | null,"facility_id"?: string | null,"id"?: string,"load_id": string,"notes"?: string | null,"reference"?: string | null,"seq": number,"timezone"?: string,"type": Database["public"]['Enums']["stop_type"],"updated_at"?: string
                  }
                  Update: {
                    "appt_end"?: string | null,"appt_start"?: string | null,"arrived_at"?: string | null,"company_id"?: string,"created_at"?: string,"departed_at"?: string | null,"facility_id"?: string | null,"id"?: string,"load_id"?: string,"notes"?: string | null,"reference"?: string | null,"seq"?: number,"timezone"?: string,"type"?: Database["public"]['Enums']["stop_type"],"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "load_stops_company_id_facility_id_fkey"
      columns: ["company_id","facility_id"]
isOneToOne: false
      referencedRelation: "facilities"
      referencedColumns: ["company_id","id"]
    },{
      foreignKeyName: "load_stops_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "companies"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "load_stops_company_id_load_id_fkey"
      columns: ["company_id","load_id"]
isOneToOne: false
      referencedRelation: "loads"
      referencedColumns: ["company_id","id"]
    }
                  ]
                },"loads": {
                  Row: {
                    "booked_at": string | null,"broker_ref": string | null,"cancelled_at": string | null,"cancelled_reason": string | null,"company_id": string,"created_at": string,"created_by": string | null,"customer_id": string | null,"delivered_at": string | null,"dispatched_at": string | null,"driver_id": string | null,"empty_miles": number | null,"id": string,"load_number": string,"notes": string | null,"source": Database["public"]['Enums']["load_source"],"status": Database["public"]['Enums']["load_status"],"total_miles": number | null,"trailer_id": string | null,"truck_id": string | null,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "booked_at"?: string | null,"broker_ref"?: string | null,"cancelled_at"?: string | null,"cancelled_reason"?: string | null,"company_id": string,"created_at"?: string,"created_by"?: string | null,"customer_id"?: string | null,"delivered_at"?: string | null,"dispatched_at"?: string | null,"driver_id"?: string | null,"empty_miles"?: number | null,"id"?: string,"load_number": string,"notes"?: string | null,"source"?: Database["public"]['Enums']["load_source"],"status"?: Database["public"]['Enums']["load_status"],"total_miles"?: number | null,"trailer_id"?: string | null,"truck_id"?: string | null,"updated_at"?: string
                  }
                  Update: {
                    "booked_at"?: string | null,"broker_ref"?: string | null,"cancelled_at"?: string | null,"cancelled_reason"?: string | null,"company_id"?: string,"created_at"?: string,"created_by"?: string | null,"customer_id"?: string | null,"delivered_at"?: string | null,"dispatched_at"?: string | null,"driver_id"?: string | null,"empty_miles"?: number | null,"id"?: string,"load_number"?: string,"notes"?: string | null,"source"?: Database["public"]['Enums']["load_source"],"status"?: Database["public"]['Enums']["load_status"],"total_miles"?: number | null,"trailer_id"?: string | null,"truck_id"?: string | null,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "loads_company_id_customer_id_fkey"
      columns: ["company_id","customer_id"]
isOneToOne: false
      referencedRelation: "customers"
      referencedColumns: ["company_id","id"]
    },{
      foreignKeyName: "loads_company_id_driver_id_fkey"
      columns: ["company_id","driver_id"]
isOneToOne: false
      referencedRelation: "drivers"
      referencedColumns: ["company_id","id"]
    },{
      foreignKeyName: "loads_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "companies"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "loads_company_id_trailer_id_fkey"
      columns: ["company_id","trailer_id"]
isOneToOne: false
      referencedRelation: "trailers"
      referencedColumns: ["company_id","id"]
    },{
      foreignKeyName: "loads_company_id_truck_id_fkey"
      columns: ["company_id","truck_id"]
isOneToOne: false
      referencedRelation: "trucks"
      referencedColumns: ["company_id","id"]
    },{
      foreignKeyName: "loads_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "users"
      referencedColumns: ["id"]
    }
                  ]
                },"maintenance_schedules": {
                  Row: {
                    "archived_at": string | null,"company_id": string,"created_at": string,"id": string,"interval_days": number | null,"interval_miles": number | null,"last_done_odometer": number | null,"last_done_on": string | null,"task": string,"trailer_id": string | null,"truck_id": string | null,"unit_type": Database["public"]['Enums']["unit_kind"],"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "archived_at"?: string | null,"company_id": string,"created_at"?: string,"id"?: string,"interval_days"?: number | null,"interval_miles"?: number | null,"last_done_odometer"?: number | null,"last_done_on"?: string | null,"task": string,"trailer_id"?: string | null,"truck_id"?: string | null,"unit_type"?: Database["public"]['Enums']["unit_kind"],"updated_at"?: string
                  }
                  Update: {
                    "archived_at"?: string | null,"company_id"?: string,"created_at"?: string,"id"?: string,"interval_days"?: number | null,"interval_miles"?: number | null,"last_done_odometer"?: number | null,"last_done_on"?: string | null,"task"?: string,"trailer_id"?: string | null,"truck_id"?: string | null,"unit_type"?: Database["public"]['Enums']["unit_kind"],"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "maintenance_schedules_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "companies"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "maintenance_schedules_trailer_fkey"
      columns: ["company_id","trailer_id"]
isOneToOne: false
      referencedRelation: "trailers"
      referencedColumns: ["company_id","id"]
    },{
      foreignKeyName: "maintenance_schedules_truck_fkey"
      columns: ["company_id","truck_id"]
isOneToOne: false
      referencedRelation: "trucks"
      referencedColumns: ["company_id","id"]
    }
                  ]
                },"memberships": {
                  Row: {
                    "company_id": string,"created_at": string,"driver_id": string | null,"id": string,"role": Database["public"]['Enums']["user_role"],"status": Database["public"]['Enums']["membership_status"],"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "company_id": string,"created_at"?: string,"driver_id"?: string | null,"id"?: string,"role": Database["public"]['Enums']["user_role"],"status"?: Database["public"]['Enums']["membership_status"],"updated_at"?: string,"user_id": string
                  }
                  Update: {
                    "company_id"?: string,"created_at"?: string,"driver_id"?: string | null,"id"?: string,"role"?: Database["public"]['Enums']["user_role"],"status"?: Database["public"]['Enums']["membership_status"],"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "memberships_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "companies"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "memberships_driver_fkey"
      columns: ["company_id","driver_id"]
isOneToOne: false
      referencedRelation: "drivers"
      referencedColumns: ["company_id","id"]
    },{
      foreignKeyName: "memberships_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "users"
      referencedColumns: ["id"]
    }
                  ]
                },"number_sequences": {
                  Row: {
                    "company_id": string,"created_at": string,"id": string,"name": string,"next_value": number,"prefix": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "company_id": string,"created_at"?: string,"id"?: string,"name": string,"next_value"?: number,"prefix"?: string,"updated_at"?: string
                  }
                  Update: {
                    "company_id"?: string,"created_at"?: string,"id"?: string,"name"?: string,"next_value"?: number,"prefix"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "number_sequences_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "companies"
      referencedColumns: ["id"]
    }
                  ]
                },"pay_profiles": {
                  Row: {
                    "basis": Database["public"]['Enums']["pay_basis"],"company_id": string,"created_at": string,"driver_id": string,"effective_from": string,"effective_to": string | null,"id": string,"minimum_cents": number | null,"notes": string | null,"percent_bp": number,"rate_cents": number,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "basis": Database["public"]['Enums']["pay_basis"],"company_id": string,"created_at"?: string,"driver_id": string,"effective_from": string,"effective_to"?: string | null,"id"?: string,"minimum_cents"?: number | null,"notes"?: string | null,"percent_bp"?: number,"rate_cents"?: number,"updated_at"?: string
                  }
                  Update: {
                    "basis"?: Database["public"]['Enums']["pay_basis"],"company_id"?: string,"created_at"?: string,"driver_id"?: string,"effective_from"?: string,"effective_to"?: string | null,"id"?: string,"minimum_cents"?: number | null,"notes"?: string | null,"percent_bp"?: number,"rate_cents"?: number,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "pay_profiles_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "companies"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "pay_profiles_driver_fkey"
      columns: ["company_id","driver_id"]
isOneToOne: false
      referencedRelation: "drivers"
      referencedColumns: ["company_id","id"]
    }
                  ]
                },"payment_allocations": {
                  Row: {
                    "amount_cents": number,"company_id": string,"created_at": string,"id": string,"invoice_id": string,"payment_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "amount_cents": number,"company_id": string,"created_at"?: string,"id"?: string,"invoice_id": string,"payment_id": string
                  }
                  Update: {
                    "amount_cents"?: number,"company_id"?: string,"created_at"?: string,"id"?: string,"invoice_id"?: string,"payment_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "payment_allocations_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "companies"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "payment_allocations_company_id_invoice_id_fkey"
      columns: ["company_id","invoice_id"]
isOneToOne: false
      referencedRelation: "invoices"
      referencedColumns: ["company_id","id"]
    },{
      foreignKeyName: "payment_allocations_company_id_payment_id_fkey"
      columns: ["company_id","payment_id"]
isOneToOne: false
      referencedRelation: "payments"
      referencedColumns: ["company_id","id"]
    }
                  ]
                },"payments": {
                  Row: {
                    "amount_cents": number,"company_id": string,"created_at": string,"customer_id": string | null,"id": string,"method": Database["public"]['Enums']["payment_method"],"notes": string | null,"received_on": string,"reference": string | null,"updated_at": string,"void_reason": string | null,"voided_at": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "amount_cents": number,"company_id": string,"created_at"?: string,"customer_id"?: string | null,"id"?: string,"method"?: Database["public"]['Enums']["payment_method"],"notes"?: string | null,"received_on"?: string,"reference"?: string | null,"updated_at"?: string,"void_reason"?: string | null,"voided_at"?: string | null
                  }
                  Update: {
                    "amount_cents"?: number,"company_id"?: string,"created_at"?: string,"customer_id"?: string | null,"id"?: string,"method"?: Database["public"]['Enums']["payment_method"],"notes"?: string | null,"received_on"?: string,"reference"?: string | null,"updated_at"?: string,"void_reason"?: string | null,"voided_at"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "payments_company_id_customer_id_fkey"
      columns: ["company_id","customer_id"]
isOneToOne: false
      referencedRelation: "customers"
      referencedColumns: ["company_id","id"]
    },{
      foreignKeyName: "payments_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "companies"
      referencedColumns: ["id"]
    }
                  ]
                },"push_subscriptions": {
                  Row: {
                    "auth": string | null,"company_id": string,"created_at": string,"driver_id": string,"endpoint": string,"gone_at": string | null,"gone_reason": string | null,"id": string,"kind": string,"last_sent_at": string | null,"p256dh": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "auth"?: string | null,"company_id": string,"created_at"?: string,"driver_id": string,"endpoint": string,"gone_at"?: string | null,"gone_reason"?: string | null,"id"?: string,"kind"?: string,"last_sent_at"?: string | null,"p256dh"?: string | null
                  }
                  Update: {
                    "auth"?: string | null,"company_id"?: string,"created_at"?: string,"driver_id"?: string,"endpoint"?: string,"gone_at"?: string | null,"gone_reason"?: string | null,"id"?: string,"kind"?: string,"last_sent_at"?: string | null,"p256dh"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "push_subscriptions_company_id_driver_id_fkey"
      columns: ["company_id","driver_id"]
isOneToOne: false
      referencedRelation: "drivers"
      referencedColumns: ["company_id","id"]
    },{
      foreignKeyName: "push_subscriptions_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "companies"
      referencedColumns: ["id"]
    }
                  ]
                },"rate_limit_rules": {
                  Row: {
                    "allowance": number,"because": string,"bucket": string,"per_seconds": number
                  }
                  ComputedFields: never
                  Insert: {
                    "allowance": number,"because": string,"bucket": string,"per_seconds": number
                  }
                  Update: {
                    "allowance"?: number,"because"?: string,"bucket"?: string,"per_seconds"?: number
                  }
                  Relationships: [
                    
                  ]
                },"rate_limits": {
                  Row: {
                    "bucket": string,"hits": number,"subject": string,"window_start": string
                  }
                  ComputedFields: never
                  Insert: {
                    "bucket": string,"hits": number,"subject": string,"window_start": string
                  }
                  Update: {
                    "bucket"?: string,"hits"?: number,"subject"?: string,"window_start"?: string
                  }
                  Relationships: [
                    
                  ]
                },"recurring_deductions": {
                  Row: {
                    "amount_cents": number,"company_id": string,"created_at": string,"description": string | null,"driver_id": string,"ends_on": string | null,"frequency": Database["public"]['Enums']["deduction_frequency"],"id": string,"kind": string,"starts_on": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "amount_cents": number,"company_id": string,"created_at"?: string,"description"?: string | null,"driver_id": string,"ends_on"?: string | null,"frequency"?: Database["public"]['Enums']["deduction_frequency"],"id"?: string,"kind": string,"starts_on"?: string,"updated_at"?: string
                  }
                  Update: {
                    "amount_cents"?: number,"company_id"?: string,"created_at"?: string,"description"?: string | null,"driver_id"?: string,"ends_on"?: string | null,"frequency"?: Database["public"]['Enums']["deduction_frequency"],"id"?: string,"kind"?: string,"starts_on"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "recurring_deductions_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "companies"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "recurring_deductions_driver_fkey"
      columns: ["company_id","driver_id"]
isOneToOne: false
      referencedRelation: "drivers"
      referencedColumns: ["company_id","id"]
    }
                  ]
                },"settlement_lines": {
                  Row: {
                    "amount_cents": number,"company_id": string,"created_at": string,"created_by": string | null,"description": string,"id": string,"kind": Database["public"]['Enums']["settlement_line_kind"],"load_id": string | null,"seq": number,"settlement_id": string,"source": string
                  }
                  ComputedFields: never
                  Insert: {
                    "amount_cents": number,"company_id": string,"created_at"?: string,"created_by"?: string | null,"description": string,"id"?: string,"kind": Database["public"]['Enums']["settlement_line_kind"],"load_id"?: string | null,"seq"?: number,"settlement_id": string,"source"?: string
                  }
                  Update: {
                    "amount_cents"?: number,"company_id"?: string,"created_at"?: string,"created_by"?: string | null,"description"?: string,"id"?: string,"kind"?: Database["public"]['Enums']["settlement_line_kind"],"load_id"?: string | null,"seq"?: number,"settlement_id"?: string,"source"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "settlement_lines_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "companies"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "settlement_lines_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "users"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "settlement_lines_load_fkey"
      columns: ["company_id","load_id"]
isOneToOne: false
      referencedRelation: "loads"
      referencedColumns: ["company_id","id"]
    },{
      foreignKeyName: "settlement_lines_settlement_fkey"
      columns: ["company_id","settlement_id"]
isOneToOne: false
      referencedRelation: "settlements"
      referencedColumns: ["company_id","id"]
    }
                  ]
                },"settlements": {
                  Row: {
                    "approved_at": string | null,"approved_by": string | null,"carried_in_cents": number,"carried_out_cents": number,"company_id": string,"created_at": string,"deductions_cents": number,"driver_id": string,"exceptions": NonNullable<Json>,"gross_cents": number,"hours_worked": number,"id": string,"net_cents": number,"paid_at": string | null,"paid_by": string | null,"paid_reference": string | null,"period_end": string,"period_start": string,"settlement_number": string,"statement_path": string | null,"status": Database["public"]['Enums']["settlement_status"],"updated_at": string,"void_reason": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "approved_at"?: string | null,"approved_by"?: string | null,"carried_in_cents"?: number,"carried_out_cents"?: number,"company_id": string,"created_at"?: string,"deductions_cents"?: number,"driver_id": string,"exceptions"?: NonNullable<Json>,"gross_cents"?: number,"hours_worked"?: number,"id"?: string,"net_cents"?: number,"paid_at"?: string | null,"paid_by"?: string | null,"paid_reference"?: string | null,"period_end": string,"period_start": string,"settlement_number": string,"statement_path"?: string | null,"status"?: Database["public"]['Enums']["settlement_status"],"updated_at"?: string,"void_reason"?: string | null
                  }
                  Update: {
                    "approved_at"?: string | null,"approved_by"?: string | null,"carried_in_cents"?: number,"carried_out_cents"?: number,"company_id"?: string,"created_at"?: string,"deductions_cents"?: number,"driver_id"?: string,"exceptions"?: NonNullable<Json>,"gross_cents"?: number,"hours_worked"?: number,"id"?: string,"net_cents"?: number,"paid_at"?: string | null,"paid_by"?: string | null,"paid_reference"?: string | null,"period_end"?: string,"period_start"?: string,"settlement_number"?: string,"statement_path"?: string | null,"status"?: Database["public"]['Enums']["settlement_status"],"updated_at"?: string,"void_reason"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "settlements_approved_by_fkey"
      columns: ["approved_by"]
isOneToOne: false
      referencedRelation: "users"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "settlements_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "companies"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "settlements_driver_fkey"
      columns: ["company_id","driver_id"]
isOneToOne: false
      referencedRelation: "drivers"
      referencedColumns: ["company_id","id"]
    },{
      foreignKeyName: "settlements_paid_by_fkey"
      columns: ["paid_by"]
isOneToOne: false
      referencedRelation: "users"
      referencedColumns: ["id"]
    }
                  ]
                },"subscriptions": {
                  Row: {
                    "ai_quota": number,"billed_extra_trucks": number,"billing_period": string | null,"cancel_at_period_end": boolean,"company_id": string,"created_at": string,"current_period_end": string | null,"id": string,"paddle_customer_id": string | null,"paddle_subscription_id": string | null,"plan": string,"provider": string,"status": Database["public"]['Enums']["subscription_status"],"trial_ends_at": string | null,"truck_limit": number,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "ai_quota"?: number,"billed_extra_trucks"?: number,"billing_period"?: string | null,"cancel_at_period_end"?: boolean,"company_id": string,"created_at"?: string,"current_period_end"?: string | null,"id"?: string,"paddle_customer_id"?: string | null,"paddle_subscription_id"?: string | null,"plan"?: string,"provider"?: string,"status"?: Database["public"]['Enums']["subscription_status"],"trial_ends_at"?: string | null,"truck_limit"?: number,"updated_at"?: string
                  }
                  Update: {
                    "ai_quota"?: number,"billed_extra_trucks"?: number,"billing_period"?: string | null,"cancel_at_period_end"?: boolean,"company_id"?: string,"created_at"?: string,"current_period_end"?: string | null,"id"?: string,"paddle_customer_id"?: string | null,"paddle_subscription_id"?: string | null,"plan"?: string,"provider"?: string,"status"?: Database["public"]['Enums']["subscription_status"],"trial_ends_at"?: string | null,"truck_limit"?: number,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "subscriptions_company_id_fkey"
      columns: ["company_id"]
isOneToOne: true
      referencedRelation: "companies"
      referencedColumns: ["id"]
    }
                  ]
                },"suggestions": {
                  Row: {
                    "action_name": string | null,"action_params": NonNullable<Json>,"company_id": string,"created_at": string,"dedupe_key": string,"detail": string | null,"event_id": string | null,"id": string,"payload": NonNullable<Json>,"resolved_at": string | null,"resolved_by": string | null,"status": string,"subject_id": string | null,"subject_type": string | null,"title": string,"type": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "action_name"?: string | null,"action_params"?: NonNullable<Json>,"company_id": string,"created_at"?: string,"dedupe_key": string,"detail"?: string | null,"event_id"?: string | null,"id"?: string,"payload"?: NonNullable<Json>,"resolved_at"?: string | null,"resolved_by"?: string | null,"status"?: string,"subject_id"?: string | null,"subject_type"?: string | null,"title": string,"type": string,"updated_at"?: string
                  }
                  Update: {
                    "action_name"?: string | null,"action_params"?: NonNullable<Json>,"company_id"?: string,"created_at"?: string,"dedupe_key"?: string,"detail"?: string | null,"event_id"?: string | null,"id"?: string,"payload"?: NonNullable<Json>,"resolved_at"?: string | null,"resolved_by"?: string | null,"status"?: string,"subject_id"?: string | null,"subject_type"?: string | null,"title"?: string,"type"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "suggestions_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "companies"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "suggestions_resolved_by_fkey"
      columns: ["resolved_by"]
isOneToOne: false
      referencedRelation: "users"
      referencedColumns: ["id"]
    }
                  ]
                },"trailers": {
                  Row: {
                    "archived_at": string | null,"company_id": string,"created_at": string,"id": string,"status": Database["public"]['Enums']["unit_status"],"type": Database["public"]['Enums']["trailer_type"],"unit_number": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "archived_at"?: string | null,"company_id": string,"created_at"?: string,"id"?: string,"status"?: Database["public"]['Enums']["unit_status"],"type"?: Database["public"]['Enums']["trailer_type"],"unit_number": string,"updated_at"?: string
                  }
                  Update: {
                    "archived_at"?: string | null,"company_id"?: string,"created_at"?: string,"id"?: string,"status"?: Database["public"]['Enums']["unit_status"],"type"?: Database["public"]['Enums']["trailer_type"],"unit_number"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "trailers_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "companies"
      referencedColumns: ["id"]
    }
                  ]
                },"trucks": {
                  Row: {
                    "archived_at": string | null,"company_id": string,"created_at": string,"id": string,"odometer_miles": number | null,"owner_driver_id": string | null,"plate": string | null,"status": Database["public"]['Enums']["unit_status"],"unit_number": string,"updated_at": string,"vin": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "archived_at"?: string | null,"company_id": string,"created_at"?: string,"id"?: string,"odometer_miles"?: number | null,"owner_driver_id"?: string | null,"plate"?: string | null,"status"?: Database["public"]['Enums']["unit_status"],"unit_number": string,"updated_at"?: string,"vin"?: string | null
                  }
                  Update: {
                    "archived_at"?: string | null,"company_id"?: string,"created_at"?: string,"id"?: string,"odometer_miles"?: number | null,"owner_driver_id"?: string | null,"plate"?: string | null,"status"?: Database["public"]['Enums']["unit_status"],"unit_number"?: string,"updated_at"?: string,"vin"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "trucks_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "companies"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "trucks_company_id_owner_driver_id_fkey"
      columns: ["company_id","owner_driver_id"]
isOneToOne: false
      referencedRelation: "drivers"
      referencedColumns: ["company_id","id"]
    }
                  ]
                },"users": {
                  Row: {
                    "auth_id": string,"created_at": string,"email": string,"id": string,"name": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "auth_id": string,"created_at"?: string,"email": string,"id"?: string,"name"?: string,"updated_at"?: string
                  }
                  Update: {
                    "auth_id"?: string,"created_at"?: string,"email"?: string,"id"?: string,"name"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    
                  ]
                },"work_orders": {
                  Row: {
                    "company_id": string,"completed_on": string | null,"cost_cents": number,"created_at": string,"created_by": string | null,"description": string,"expense_id": string | null,"id": string,"note": string | null,"odometer_miles": number | null,"opened_on": string,"schedule_id": string | null,"status": Database["public"]['Enums']["work_order_status"],"trailer_id": string | null,"truck_id": string | null,"unit_type": Database["public"]['Enums']["unit_kind"],"updated_at": string,"vendor": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "company_id": string,"completed_on"?: string | null,"cost_cents"?: number,"created_at"?: string,"created_by"?: string | null,"description": string,"expense_id"?: string | null,"id"?: string,"note"?: string | null,"odometer_miles"?: number | null,"opened_on"?: string,"schedule_id"?: string | null,"status"?: Database["public"]['Enums']["work_order_status"],"trailer_id"?: string | null,"truck_id"?: string | null,"unit_type"?: Database["public"]['Enums']["unit_kind"],"updated_at"?: string,"vendor"?: string | null
                  }
                  Update: {
                    "company_id"?: string,"completed_on"?: string | null,"cost_cents"?: number,"created_at"?: string,"created_by"?: string | null,"description"?: string,"expense_id"?: string | null,"id"?: string,"note"?: string | null,"odometer_miles"?: number | null,"opened_on"?: string,"schedule_id"?: string | null,"status"?: Database["public"]['Enums']["work_order_status"],"trailer_id"?: string | null,"truck_id"?: string | null,"unit_type"?: Database["public"]['Enums']["unit_kind"],"updated_at"?: string,"vendor"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "work_orders_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "companies"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "work_orders_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "users"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "work_orders_expense_fkey"
      columns: ["company_id","expense_id"]
isOneToOne: false
      referencedRelation: "expenses"
      referencedColumns: ["company_id","id"]
    },{
      foreignKeyName: "work_orders_schedule_fkey"
      columns: ["company_id","schedule_id"]
isOneToOne: false
      referencedRelation: "maintenance_schedules"
      referencedColumns: ["company_id","id"]
    },{
      foreignKeyName: "work_orders_trailer_fkey"
      columns: ["company_id","trailer_id"]
isOneToOne: false
      referencedRelation: "trailers"
      referencedColumns: ["company_id","id"]
    },{
      foreignKeyName: "work_orders_truck_fkey"
      columns: ["company_id","truck_id"]
isOneToOne: false
      referencedRelation: "trucks"
      referencedColumns: ["company_id","id"]
    }
                  ]
                }
          }
          Views: {
            [_ in never]: never
          }
          Functions: {
            "auth_company_ids":
{ Args: Record<PropertyKey, never>; Returns: string[]
                           },
"auth_driver_ids":
{ Args: Record<PropertyKey, never>; Returns: string[]
                           },
"auth_member_company_ids":
{ Args: Record<PropertyKey, never>; Returns: string[]
                           },
"auth_user_id":
{ Args: Record<PropertyKey, never>; Returns: string
                           },
"create_invoice_for_load":
{ Args: { "p_load_id": string }; Returns: string
                           },
"question_settlement_line":
{ Args: { "p_line_id": string,"p_note": string }; Returns: string
                           },
"request_fuel_match":
{ Args: Record<PropertyKey, never>; Returns: undefined
                           },
"request_week_build":
{ Args: { "p_day"?: string }; Returns: undefined
                           },
"tm_accept_invitation":
{ Args: { "p_token": string }; Returns: string
                           },
"tm_apply_tenant_rls":
{ Args: { "p_ops"?: string,"p_table": string }; Returns: undefined
                           },
"tm_charge_words":
{ Args: { "p_kind": Database["public"]['Enums']["charge_kind"] }; Returns: string
                           },
"tm_company_id_functions":
{ Args: Record<PropertyKey, never>; Returns: {
              "arguments": string,"function_name": string
            }[]
                           },
"tm_create_company_with_owner":
{ Args: { "p_dot_number": string,"p_mc_number": string,"p_name": string,"p_timezone": string }; Returns: string
                           },
"tm_next_settlement_number":
{ Args: { "p_company_id": string }; Returns: string
                           },
"tm_rate_take":
{ Args: { "p_bucket": string }; Returns: {
              "allowed": boolean,"remaining": number,"retry_after": number
            }[]
                           },
"tm_record_ai_cost":
{ Args: { "p_company_id": string,"p_cost_micros": number,"p_month": string }; Returns: undefined
                           },
"tm_record_billing_event":
{ Args: { "p_event_id": string,"p_event_type": string,"p_occurred_at": string,"p_raw_body": string,"p_signature": string }; Returns: undefined
                           },
"tm_reserve_ai_document":
{ Args: { "p_company_id": string,"p_month": string,"p_quota": number }; Returns: boolean
                           },
"tm_tenant_tables":
{ Args: Record<PropertyKey, never>; Returns: {
              "table_name": string
            }[]
                           }
          }
          Enums: {
            "charge_kind": "linehaul"|"fuel_surcharge"|"detention"|"lumper"|"layover"|"tonu"|"other","compliance_kind": "cdl"|"medical"|"registration"|"insurance"|"inspection","customer_type": "broker"|"shipper","deduction_frequency": "weekly"|"monthly","document_kind": "rate_con"|"bol"|"pod"|"receipt"|"lumper","driver_fact_kind": "arrived"|"departed"|"document_captured","driver_status": "active"|"inactive","driver_type": "company"|"owner_operator","expense_category": "fuel"|"tolls"|"scales"|"repair"|"tires"|"permits"|"insurance"|"lumper"|"parking"|"supplies"|"other","extraction_status": "uploaded"|"extracting"|"needs_review"|"confirmed"|"failed","factoring_status": "submitted"|"advanced"|"reserve_released"|"rejected"|"charged_back","fuel_source": "import"|"receipt"|"manual","geocode_status": "pending"|"found"|"not_found"|"manual","ifta_status": "draft"|"reviewed"|"filed"|"void","import_kind": "trucks"|"drivers"|"customers"|"fuel","invitation_status": "pending"|"accepted"|"revoked","invoice_send_mode": "email"|"own_portal","invoice_status": "draft"|"sent"|"partly_paid"|"paid"|"void","load_source": "rate_con"|"manual","load_status": "draft"|"booked"|"dispatched"|"in_transit"|"delivered"|"cancelled","membership_status": "active"|"invited"|"disabled","pay_basis": "per_mile"|"percent"|"flat"|"hourly","payment_method": "check"|"ach"|"wire"|"card"|"cash"|"factoring"|"other","settlement_line_kind": "earning"|"deduction"|"reimbursement"|"advance"|"adjustment","settlement_status": "draft"|"approved"|"paid"|"void","stop_type": "pickup"|"delivery","subscription_status": "trialing"|"active"|"past_due"|"cancelled","trailer_type": "dry_van"|"reefer"|"flatbed","unit_kind": "truck"|"trailer","unit_status": "active"|"inactive"|"in_shop","user_role": "owner"|"dispatcher"|"accounting"|"driver","work_order_status": "planned"|"in_progress"|"done"|"void"
          }
          CompositeTypes: {
            [_ in never]: never
          }
        }
}

type DatabaseWithoutInternals = Omit<Database, '__InternalSupabase'>

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
  ? (DefaultSchema["Tables"] & DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
      Row: infer R
    }
    ? R
    : never
  : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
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
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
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
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never
> = DefaultSchemaEnumNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
  ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
  : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never
> = PublicCompositeTypeNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
  ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
  : never

export const Constants = {
  "public": {
          Enums: {
            "charge_kind": ["linehaul", "fuel_surcharge", "detention", "lumper", "layover", "tonu", "other"],"compliance_kind": ["cdl", "medical", "registration", "insurance", "inspection"],"customer_type": ["broker", "shipper"],"deduction_frequency": ["weekly", "monthly"],"document_kind": ["rate_con", "bol", "pod", "receipt", "lumper"],"driver_fact_kind": ["arrived", "departed", "document_captured"],"driver_status": ["active", "inactive"],"driver_type": ["company", "owner_operator"],"expense_category": ["fuel", "tolls", "scales", "repair", "tires", "permits", "insurance", "lumper", "parking", "supplies", "other"],"extraction_status": ["uploaded", "extracting", "needs_review", "confirmed", "failed"],"factoring_status": ["submitted", "advanced", "reserve_released", "rejected", "charged_back"],"fuel_source": ["import", "receipt", "manual"],"geocode_status": ["pending", "found", "not_found", "manual"],"ifta_status": ["draft", "reviewed", "filed", "void"],"import_kind": ["trucks", "drivers", "customers", "fuel"],"invitation_status": ["pending", "accepted", "revoked"],"invoice_send_mode": ["email", "own_portal"],"invoice_status": ["draft", "sent", "partly_paid", "paid", "void"],"load_source": ["rate_con", "manual"],"load_status": ["draft", "booked", "dispatched", "in_transit", "delivered", "cancelled"],"membership_status": ["active", "invited", "disabled"],"pay_basis": ["per_mile", "percent", "flat", "hourly"],"payment_method": ["check", "ach", "wire", "card", "cash", "factoring", "other"],"settlement_line_kind": ["earning", "deduction", "reimbursement", "advance", "adjustment"],"settlement_status": ["draft", "approved", "paid", "void"],"stop_type": ["pickup", "delivery"],"subscription_status": ["trialing", "active", "past_due", "cancelled"],"trailer_type": ["dry_van", "reefer", "flatbed"],"unit_kind": ["truck", "trailer"],"unit_status": ["active", "inactive", "in_shop"],"user_role": ["owner", "dispatcher", "accounting", "driver"],"work_order_status": ["planned", "in_progress", "done", "void"]
          }
        }
} as const
