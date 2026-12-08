


SET statement_timeout = 0;
SET lock_timeout = 0;
SET idle_in_transaction_session_timeout = 0;
SET client_encoding = 'UTF8';
SET standard_conforming_strings = on;
SELECT pg_catalog.set_config('search_path', '', false);
SET check_function_bodies = false;
SET xmloption = content;
SET client_min_messages = warning;
SET row_security = off;


COMMENT ON SCHEMA "public" IS 'standard public schema';



CREATE EXTENSION IF NOT EXISTS "pg_stat_statements" WITH SCHEMA "extensions";






CREATE EXTENSION IF NOT EXISTS "pgcrypto" WITH SCHEMA "extensions";






CREATE EXTENSION IF NOT EXISTS "supabase_vault" WITH SCHEMA "vault";






CREATE EXTENSION IF NOT EXISTS "uuid-ossp" WITH SCHEMA "extensions";






CREATE OR REPLACE FUNCTION "public"."handle_new_user"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
BEGIN
  INSERT INTO public.users (id, email, name, avatar_url)
  VALUES (
    NEW.id,
    NEW.email,
    COALESCE(
      NEW.raw_user_meta_data->>'full_name',
      NEW.raw_user_meta_data->>'name',
      split_part(NEW.email, '@', 1)
    ),
    NEW.raw_user_meta_data->>'avatar_url'
  )
  ON CONFLICT (id) DO UPDATE SET
    email = EXCLUDED.email,
    name = COALESCE(NULLIF(EXCLUDED.name, ''), public.users.name),
    avatar_url = COALESCE(EXCLUDED.avatar_url, public.users.avatar_url);
  RETURN NEW;
END;
$$;


ALTER FUNCTION "public"."handle_new_user"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."is_group_admin"("gid" "uuid") RETURNS boolean
    LANGUAGE "sql" STABLE
    AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.group_members gm
    WHERE gm.group_id = gid
      AND gm.user_id = auth.uid()
      AND gm.role = 'admin'
  );
$$;


ALTER FUNCTION "public"."is_group_admin"("gid" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."is_group_member"("gid" "uuid") RETURNS boolean
    LANGUAGE "sql" STABLE
    AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.group_members gm
    WHERE gm.group_id = gid
      AND gm.user_id = auth.uid()
  );
$$;


ALTER FUNCTION "public"."is_group_member"("gid" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."is_group_member"("gid" "uuid", "uid" "uuid") RETURNS boolean
    LANGUAGE "sql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
  select exists (
    select 1
    from group_members
    where group_id = gid
      and user_id = uid
  );
$$;


ALTER FUNCTION "public"."is_group_member"("gid" "uuid", "uid" "uuid") OWNER TO "postgres";

SET default_tablespace = '';

SET default_table_access_method = "heap";


CREATE TABLE IF NOT EXISTS "public"."expense_splits" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "expense_id" "uuid" NOT NULL,
    "user_id" "uuid" NOT NULL,
    "amount_owed" numeric(10,2) NOT NULL,
    "status" "text" DEFAULT 'pending'::"text" NOT NULL,
    "created_at" timestamp with time zone DEFAULT CURRENT_TIMESTAMP,
    "updated_at" timestamp with time zone DEFAULT CURRENT_TIMESTAMP,
    "paid_at" timestamp with time zone,
    "approved_at" timestamp with time zone,
    CONSTRAINT "expense_splits_amount_owed_check" CHECK (("amount_owed" >= (0)::numeric)),
    CONSTRAINT "expense_splits_status_check" CHECK (("status" = ANY (ARRAY['pending'::"text", 'paid'::"text", 'approved'::"text"])))
);


ALTER TABLE "public"."expense_splits" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."expenses" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "group_id" "uuid" NOT NULL,
    "paid_by" "uuid" NOT NULL,
    "title" "text" NOT NULL,
    "description" "text",
    "total_amount" numeric(10,2) NOT NULL,
    "date" "date" NOT NULL,
    "created_at" timestamp with time zone DEFAULT CURRENT_TIMESTAMP,
    "updated_at" timestamp with time zone DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "expenses_total_amount_check" CHECK (("total_amount" > (0)::numeric))
);


ALTER TABLE "public"."expenses" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."game_actions" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "round_id" "uuid" NOT NULL,
    "user_id" "uuid" NOT NULL,
    "action_type" "text" NOT NULL,
    "amount" numeric(12,2) DEFAULT 0,
    "sequence" integer NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"(),
    CONSTRAINT "game_actions_action_type_check" CHECK (("action_type" = ANY (ARRAY['bet'::"text", 'raise'::"text", 'call'::"text", 'fold'::"text", 'show'::"text", 'sideshow'::"text", 'pack'::"text", 'boot'::"text"])))
);


ALTER TABLE "public"."game_actions" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."game_player_cards" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "round_id" "uuid" NOT NULL,
    "user_id" "uuid" NOT NULL,
    "cards" "jsonb" DEFAULT '[]'::"jsonb" NOT NULL,
    "is_seen" boolean DEFAULT false NOT NULL
);


ALTER TABLE "public"."game_player_cards" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."game_players" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "table_id" "uuid" NOT NULL,
    "user_id" "uuid" NOT NULL,
    "seat_number" integer NOT NULL,
    "chip_balance" numeric(12,2) DEFAULT 1000 NOT NULL,
    "is_active" boolean DEFAULT true NOT NULL,
    "joined_at" timestamp with time zone DEFAULT "now"(),
    CONSTRAINT "game_players_seat_number_check" CHECK ((("seat_number" >= 1) AND ("seat_number" <= 7)))
);


ALTER TABLE "public"."game_players" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."game_rounds" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "table_id" "uuid" NOT NULL,
    "round_number" integer DEFAULT 1 NOT NULL,
    "pot_amount" numeric(12,2) DEFAULT 0 NOT NULL,
    "boot_amount" numeric(12,2) DEFAULT 10 NOT NULL,
    "winner_id" "uuid",
    "current_turn_user_id" "uuid",
    "current_bet" numeric(12,2) DEFAULT 0 NOT NULL,
    "status" "text" DEFAULT 'dealing'::"text" NOT NULL,
    "cards_deck" "jsonb",
    "started_at" timestamp with time zone DEFAULT "now"(),
    "ended_at" timestamp with time zone,
    "expense_id" "uuid",
    CONSTRAINT "game_rounds_status_check" CHECK (("status" = ANY (ARRAY['dealing'::"text", 'betting'::"text", 'showdown'::"text", 'completed'::"text"])))
);


ALTER TABLE "public"."game_rounds" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."game_tables" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "name" "text" NOT NULL,
    "group_id" "uuid" NOT NULL,
    "created_by" "uuid" NOT NULL,
    "min_bet" numeric(12,2) DEFAULT 10 NOT NULL,
    "max_players" integer DEFAULT 4 NOT NULL,
    "status" "text" DEFAULT 'waiting'::"text" NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"(),
    CONSTRAINT "game_tables_max_players_check" CHECK ((("max_players" >= 2) AND ("max_players" <= 7))),
    CONSTRAINT "game_tables_min_bet_check" CHECK (("min_bet" > (0)::numeric)),
    CONSTRAINT "game_tables_status_check" CHECK (("status" = ANY (ARRAY['waiting'::"text", 'playing'::"text", 'finished'::"text"])))
);


ALTER TABLE "public"."game_tables" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."group_invites" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "group_id" "uuid" NOT NULL,
    "email" "text" NOT NULL,
    "invited_by" "uuid" NOT NULL,
    "token" "text" DEFAULT "encode"("extensions"."gen_random_bytes"(32), 'hex'::"text") NOT NULL,
    "accepted_at" timestamp with time zone,
    "created_at" timestamp with time zone DEFAULT "now"(),
    "expires_at" timestamp with time zone DEFAULT ("now"() + '7 days'::interval)
);


ALTER TABLE "public"."group_invites" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."group_members" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "group_id" "uuid" NOT NULL,
    "user_id" "uuid" NOT NULL,
    "role" "text" DEFAULT 'member'::"text" NOT NULL,
    "joined_at" timestamp with time zone DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "group_members_role_check" CHECK (("role" = ANY (ARRAY['admin'::"text", 'member'::"text"])))
);


ALTER TABLE "public"."group_members" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."groups" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "name" "text" NOT NULL,
    "description" "text",
    "created_by" "uuid" NOT NULL,
    "created_at" timestamp with time zone DEFAULT CURRENT_TIMESTAMP,
    "updated_at" timestamp with time zone DEFAULT CURRENT_TIMESTAMP
);


ALTER TABLE "public"."groups" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."push_subscriptions" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "user_id" "uuid",
    "subscription" "jsonb" NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"()
);


ALTER TABLE "public"."push_subscriptions" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."users" (
    "id" "uuid" NOT NULL,
    "name" "text" NOT NULL,
    "email" "text" NOT NULL,
    "avatar_url" "text",
    "created_at" timestamp with time zone DEFAULT CURRENT_TIMESTAMP,
    "updated_at" timestamp with time zone DEFAULT CURRENT_TIMESTAMP,
    "bank_qr" "text"
);


ALTER TABLE "public"."users" OWNER TO "postgres";


ALTER TABLE ONLY "public"."expense_splits"
    ADD CONSTRAINT "expense_splits_expense_id_user_id_key" UNIQUE ("expense_id", "user_id");



ALTER TABLE ONLY "public"."expense_splits"
    ADD CONSTRAINT "expense_splits_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."expenses"
    ADD CONSTRAINT "expenses_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."game_actions"
    ADD CONSTRAINT "game_actions_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."game_player_cards"
    ADD CONSTRAINT "game_player_cards_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."game_player_cards"
    ADD CONSTRAINT "game_player_cards_round_id_user_id_key" UNIQUE ("round_id", "user_id");



ALTER TABLE ONLY "public"."game_players"
    ADD CONSTRAINT "game_players_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."game_players"
    ADD CONSTRAINT "game_players_table_id_seat_number_key" UNIQUE ("table_id", "seat_number");



ALTER TABLE ONLY "public"."game_players"
    ADD CONSTRAINT "game_players_table_id_user_id_key" UNIQUE ("table_id", "user_id");



ALTER TABLE ONLY "public"."game_rounds"
    ADD CONSTRAINT "game_rounds_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."game_rounds"
    ADD CONSTRAINT "game_rounds_table_id_round_number_key" UNIQUE ("table_id", "round_number");



ALTER TABLE ONLY "public"."game_tables"
    ADD CONSTRAINT "game_tables_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."group_invites"
    ADD CONSTRAINT "group_invites_group_id_email_key" UNIQUE ("group_id", "email");



ALTER TABLE ONLY "public"."group_invites"
    ADD CONSTRAINT "group_invites_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."group_invites"
    ADD CONSTRAINT "group_invites_token_key" UNIQUE ("token");



ALTER TABLE ONLY "public"."group_members"
    ADD CONSTRAINT "group_members_group_id_user_id_key" UNIQUE ("group_id", "user_id");



ALTER TABLE ONLY "public"."group_members"
    ADD CONSTRAINT "group_members_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."groups"
    ADD CONSTRAINT "groups_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."push_subscriptions"
    ADD CONSTRAINT "push_subscriptions_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."users"
    ADD CONSTRAINT "users_email_key" UNIQUE ("email");



ALTER TABLE ONLY "public"."users"
    ADD CONSTRAINT "users_pkey" PRIMARY KEY ("id");



CREATE INDEX "idx_expense_splits_expense_id" ON "public"."expense_splits" USING "btree" ("expense_id");



CREATE INDEX "idx_expense_splits_user_id" ON "public"."expense_splits" USING "btree" ("user_id");



CREATE INDEX "idx_expenses_group_id" ON "public"."expenses" USING "btree" ("group_id");



CREATE INDEX "idx_expenses_paid_by" ON "public"."expenses" USING "btree" ("paid_by");



CREATE INDEX "idx_game_actions_round_id" ON "public"."game_actions" USING "btree" ("round_id");



CREATE INDEX "idx_game_player_cards_round_id" ON "public"."game_player_cards" USING "btree" ("round_id");



CREATE INDEX "idx_game_players_table_id" ON "public"."game_players" USING "btree" ("table_id");



CREATE INDEX "idx_game_players_user_id" ON "public"."game_players" USING "btree" ("user_id");



CREATE INDEX "idx_game_rounds_status" ON "public"."game_rounds" USING "btree" ("status");



CREATE INDEX "idx_game_rounds_table_id" ON "public"."game_rounds" USING "btree" ("table_id");



CREATE INDEX "idx_game_tables_group_id" ON "public"."game_tables" USING "btree" ("group_id");



CREATE INDEX "idx_game_tables_status" ON "public"."game_tables" USING "btree" ("status");



CREATE INDEX "idx_group_members_group_id" ON "public"."group_members" USING "btree" ("group_id");



CREATE INDEX "idx_group_members_user_id" ON "public"."group_members" USING "btree" ("user_id");



CREATE UNIQUE INDEX "push_subscriptions_expr_idx" ON "public"."push_subscriptions" USING "btree" ((("subscription" ->> 'endpoint'::"text")));



ALTER TABLE ONLY "public"."expense_splits"
    ADD CONSTRAINT "expense_splits_expense_id_fkey" FOREIGN KEY ("expense_id") REFERENCES "public"."expenses"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."expense_splits"
    ADD CONSTRAINT "expense_splits_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."expenses"
    ADD CONSTRAINT "expenses_group_id_fkey" FOREIGN KEY ("group_id") REFERENCES "public"."groups"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."expenses"
    ADD CONSTRAINT "expenses_paid_by_fkey" FOREIGN KEY ("paid_by") REFERENCES "public"."users"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."game_actions"
    ADD CONSTRAINT "game_actions_round_id_fkey" FOREIGN KEY ("round_id") REFERENCES "public"."game_rounds"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."game_actions"
    ADD CONSTRAINT "game_actions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."game_player_cards"
    ADD CONSTRAINT "game_player_cards_round_id_fkey" FOREIGN KEY ("round_id") REFERENCES "public"."game_rounds"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."game_player_cards"
    ADD CONSTRAINT "game_player_cards_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."game_players"
    ADD CONSTRAINT "game_players_table_id_fkey" FOREIGN KEY ("table_id") REFERENCES "public"."game_tables"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."game_players"
    ADD CONSTRAINT "game_players_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."game_rounds"
    ADD CONSTRAINT "game_rounds_current_turn_user_id_fkey" FOREIGN KEY ("current_turn_user_id") REFERENCES "public"."users"("id");



ALTER TABLE ONLY "public"."game_rounds"
    ADD CONSTRAINT "game_rounds_expense_id_fkey" FOREIGN KEY ("expense_id") REFERENCES "public"."expenses"("id");



ALTER TABLE ONLY "public"."game_rounds"
    ADD CONSTRAINT "game_rounds_table_id_fkey" FOREIGN KEY ("table_id") REFERENCES "public"."game_tables"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."game_rounds"
    ADD CONSTRAINT "game_rounds_winner_id_fkey" FOREIGN KEY ("winner_id") REFERENCES "public"."users"("id");



ALTER TABLE ONLY "public"."game_tables"
    ADD CONSTRAINT "game_tables_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."game_tables"
    ADD CONSTRAINT "game_tables_group_id_fkey" FOREIGN KEY ("group_id") REFERENCES "public"."groups"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."group_invites"
    ADD CONSTRAINT "group_invites_group_id_fkey" FOREIGN KEY ("group_id") REFERENCES "public"."groups"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."group_invites"
    ADD CONSTRAINT "group_invites_invited_by_fkey" FOREIGN KEY ("invited_by") REFERENCES "public"."users"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."group_members"
    ADD CONSTRAINT "group_members_group_id_fkey" FOREIGN KEY ("group_id") REFERENCES "public"."groups"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."group_members"
    ADD CONSTRAINT "group_members_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."groups"
    ADD CONSTRAINT "groups_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."push_subscriptions"
    ADD CONSTRAINT "push_subscriptions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "auth"."users"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."users"
    ADD CONSTRAINT "users_id_fkey" FOREIGN KEY ("id") REFERENCES "auth"."users"("id") ON DELETE CASCADE;



CREATE POLICY "Admins can create invites" ON "public"."group_invites" FOR INSERT TO "authenticated" WITH CHECK ((("auth"."uid"() = "invited_by") AND (EXISTS ( SELECT 1
   FROM "public"."group_members"
  WHERE (("group_members"."group_id" = "group_invites"."group_id") AND ("group_members"."user_id" = "auth"."uid"()) AND ("group_members"."role" = 'admin'::"text"))))));



CREATE POLICY "Admins can delete groups" ON "public"."groups" FOR DELETE TO "authenticated" USING ((EXISTS ( SELECT 1
   FROM "public"."group_members"
  WHERE (("group_members"."group_id" = "groups"."id") AND ("group_members"."user_id" = "auth"."uid"()) AND ("group_members"."role" = 'admin'::"text")))));



CREATE POLICY "Admins can delete invites" ON "public"."group_invites" FOR DELETE TO "authenticated" USING ((EXISTS ( SELECT 1
   FROM "public"."group_members"
  WHERE (("group_members"."group_id" = "group_invites"."group_id") AND ("group_members"."user_id" = "auth"."uid"()) AND ("group_members"."role" = 'admin'::"text")))));



CREATE POLICY "Admins can read invites" ON "public"."group_invites" FOR SELECT TO "authenticated" USING ((("invited_by" = "auth"."uid"()) OR (EXISTS ( SELECT 1
   FROM "public"."group_members"
  WHERE (("group_members"."group_id" = "group_invites"."group_id") AND ("group_members"."user_id" = "auth"."uid"()) AND ("group_members"."role" = 'admin'::"text"))))));



CREATE POLICY "Admins can update groups" ON "public"."groups" FOR UPDATE TO "authenticated" USING ((EXISTS ( SELECT 1
   FROM "public"."group_members"
  WHERE (("group_members"."group_id" = "groups"."id") AND ("group_members"."user_id" = "auth"."uid"()) AND ("group_members"."role" = 'admin'::"text"))))) WITH CHECK ((EXISTS ( SELECT 1
   FROM "public"."group_members"
  WHERE (("group_members"."group_id" = "groups"."id") AND ("group_members"."user_id" = "auth"."uid"()) AND ("group_members"."role" = 'admin'::"text")))));



CREATE POLICY "Admins can update member roles" ON "public"."group_members" FOR UPDATE TO "authenticated" USING ((EXISTS ( SELECT 1
   FROM "public"."group_members" "gm2"
  WHERE (("gm2"."group_id" = "group_members"."group_id") AND ("gm2"."user_id" = "auth"."uid"()) AND ("gm2"."role" = 'admin'::"text"))))) WITH CHECK ((EXISTS ( SELECT 1
   FROM "public"."group_members" "gm2"
  WHERE (("gm2"."group_id" = "group_members"."group_id") AND ("gm2"."user_id" = "auth"."uid"()) AND ("gm2"."role" = 'admin'::"text")))));



CREATE POLICY "Admins or self can add members" ON "public"."group_members" FOR INSERT TO "authenticated" WITH CHECK ((("auth"."uid"() = "user_id") OR (EXISTS ( SELECT 1
   FROM "public"."group_members" "gm2"
  WHERE (("gm2"."group_id" = "group_members"."group_id") AND ("gm2"."user_id" = "auth"."uid"()) AND ("gm2"."role" = 'admin'::"text"))))));



CREATE POLICY "Admins or self can remove members" ON "public"."group_members" FOR DELETE TO "authenticated" USING ((("user_id" = "auth"."uid"()) OR (EXISTS ( SELECT 1
   FROM "public"."group_members" "gm2"
  WHERE (("gm2"."group_id" = "group_members"."group_id") AND ("gm2"."user_id" = "auth"."uid"()) AND ("gm2"."role" = 'admin'::"text"))))));



CREATE POLICY "Allow authenticated full access to game_actions" ON "public"."game_actions" TO "authenticated" USING (true) WITH CHECK (true);



CREATE POLICY "Allow authenticated full access to game_player_cards" ON "public"."game_player_cards" TO "authenticated" USING (true) WITH CHECK (true);



CREATE POLICY "Allow authenticated full access to game_players" ON "public"."game_players" TO "authenticated" USING (true) WITH CHECK (true);



CREATE POLICY "Allow authenticated full access to game_rounds" ON "public"."game_rounds" TO "authenticated" USING (true) WITH CHECK (true);



CREATE POLICY "Allow authenticated full access to game_tables" ON "public"."game_tables" TO "authenticated" USING (true) WITH CHECK (true);



CREATE POLICY "Authenticated users can create groups" ON "public"."groups" FOR INSERT TO "authenticated" WITH CHECK (("auth"."uid"() = "created_by"));



CREATE POLICY "Group members can create expenses" ON "public"."expenses" FOR INSERT TO "authenticated" WITH CHECK ((("auth"."uid"() = "paid_by") AND (EXISTS ( SELECT 1
   FROM "public"."group_members"
  WHERE (("group_members"."group_id" = "expenses"."group_id") AND ("group_members"."user_id" = "auth"."uid"()))))));



CREATE POLICY "Group members can read expenses" ON "public"."expenses" FOR SELECT TO "authenticated" USING ((EXISTS ( SELECT 1
   FROM "public"."group_members"
  WHERE (("group_members"."group_id" = "expenses"."group_id") AND ("group_members"."user_id" = "auth"."uid"())))));



CREATE POLICY "Group members can read splits" ON "public"."expense_splits" FOR SELECT TO "authenticated" USING ((EXISTS ( SELECT 1
   FROM ("public"."expenses" "e"
     JOIN "public"."group_members" "gm" ON (("gm"."group_id" = "e"."group_id")))
  WHERE (("e"."id" = "expense_splits"."expense_id") AND ("gm"."user_id" = "auth"."uid"())))));



CREATE POLICY "Members can read group membership" ON "public"."group_members" FOR SELECT TO "authenticated" USING ((("user_id" = "auth"."uid"()) OR (EXISTS ( SELECT 1
   FROM "public"."group_members" "gm2"
  WHERE (("gm2"."group_id" = "group_members"."group_id") AND ("gm2"."user_id" = "auth"."uid"()))))));



CREATE POLICY "Members can read their groups" ON "public"."groups" FOR SELECT TO "authenticated" USING ((EXISTS ( SELECT 1
   FROM "public"."group_members"
  WHERE (("group_members"."group_id" = "groups"."id") AND ("group_members"."user_id" = "auth"."uid"())))));



CREATE POLICY "Payer can create splits" ON "public"."expense_splits" FOR INSERT TO "authenticated" WITH CHECK ((EXISTS ( SELECT 1
   FROM "public"."expenses" "e"
  WHERE (("e"."id" = "expense_splits"."expense_id") AND ("e"."paid_by" = "auth"."uid"())))));



CREATE POLICY "Payer can delete splits" ON "public"."expense_splits" FOR DELETE TO "authenticated" USING ((EXISTS ( SELECT 1
   FROM "public"."expenses" "e"
  WHERE (("e"."id" = "expense_splits"."expense_id") AND ("e"."paid_by" = "auth"."uid"())))));



CREATE POLICY "Payer or admin can delete expenses" ON "public"."expenses" FOR DELETE TO "authenticated" USING ((("paid_by" = "auth"."uid"()) OR (EXISTS ( SELECT 1
   FROM "public"."group_members"
  WHERE (("group_members"."group_id" = "expenses"."group_id") AND ("group_members"."user_id" = "auth"."uid"()) AND ("group_members"."role" = 'admin'::"text"))))));



CREATE POLICY "Payer or admin can update expenses" ON "public"."expenses" FOR UPDATE TO "authenticated" USING ((("paid_by" = "auth"."uid"()) OR (EXISTS ( SELECT 1
   FROM "public"."group_members"
  WHERE (("group_members"."group_id" = "expenses"."group_id") AND ("group_members"."user_id" = "auth"."uid"()) AND ("group_members"."role" = 'admin'::"text")))))) WITH CHECK ((("paid_by" = "auth"."uid"()) OR (EXISTS ( SELECT 1
   FROM "public"."group_members"
  WHERE (("group_members"."group_id" = "expenses"."group_id") AND ("group_members"."user_id" = "auth"."uid"()) AND ("group_members"."role" = 'admin'::"text"))))));



CREATE POLICY "User or payer can update splits" ON "public"."expense_splits" FOR UPDATE TO "authenticated" USING ((("user_id" = "auth"."uid"()) OR (EXISTS ( SELECT 1
   FROM "public"."expenses" "e"
  WHERE (("e"."id" = "expense_splits"."expense_id") AND ("e"."paid_by" = "auth"."uid"())))))) WITH CHECK ((("user_id" = "auth"."uid"()) OR (EXISTS ( SELECT 1
   FROM "public"."expenses" "e"
  WHERE (("e"."id" = "expense_splits"."expense_id") AND ("e"."paid_by" = "auth"."uid"()))))));



CREATE POLICY "Users can insert own profile" ON "public"."users" FOR INSERT TO "authenticated" WITH CHECK (("auth"."uid"() = "id"));



CREATE POLICY "Users can read all profiles" ON "public"."users" FOR SELECT TO "authenticated" USING (true);



CREATE POLICY "Users can update own profile" ON "public"."users" FOR UPDATE TO "authenticated" USING (("auth"."uid"() = "id")) WITH CHECK (("auth"."uid"() = "id"));



CREATE POLICY "admin can delete group" ON "public"."groups" FOR DELETE USING ("public"."is_group_admin"("id"));



CREATE POLICY "admin can update group" ON "public"."groups" FOR UPDATE USING ("public"."is_group_admin"("id")) WITH CHECK ("public"."is_group_admin"("id"));



CREATE POLICY "admin manages members" ON "public"."group_members" USING ("public"."is_group_admin"("group_id")) WITH CHECK ("public"."is_group_admin"("group_id"));



CREATE POLICY "create expenses" ON "public"."expenses" FOR INSERT WITH CHECK ((("auth"."uid"() = "paid_by") AND "public"."is_group_member"("group_id")));



CREATE POLICY "create group" ON "public"."groups" FOR INSERT WITH CHECK (("auth"."uid"() = "created_by"));



CREATE POLICY "create invites" ON "public"."group_invites" FOR INSERT WITH CHECK ("public"."is_group_admin"("group_id"));



CREATE POLICY "create splits" ON "public"."expense_splits" FOR INSERT WITH CHECK ((EXISTS ( SELECT 1
   FROM "public"."expenses" "e"
  WHERE (("e"."id" = "expense_splits"."expense_id") AND ("e"."paid_by" = "auth"."uid"())))));



CREATE POLICY "delete expenses" ON "public"."expenses" FOR DELETE USING ((("auth"."uid"() = "paid_by") OR "public"."is_group_admin"("group_id")));



CREATE POLICY "delete invites" ON "public"."group_invites" FOR DELETE USING ("public"."is_group_admin"("group_id"));



CREATE POLICY "delete splits" ON "public"."expense_splits" FOR DELETE USING ((EXISTS ( SELECT 1
   FROM "public"."expenses" "e"
  WHERE (("e"."id" = "expense_splits"."expense_id") AND ("e"."paid_by" = "auth"."uid"())))));



ALTER TABLE "public"."game_actions" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."game_player_cards" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."game_players" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."game_rounds" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."game_tables" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "insert own profile" ON "public"."users" FOR INSERT WITH CHECK (("auth"."uid"() = "id"));



CREATE POLICY "join group (self only)" ON "public"."group_members" FOR INSERT WITH CHECK (("auth"."uid"() = "user_id"));



CREATE POLICY "members can read groups" ON "public"."groups" FOR SELECT USING ("public"."is_group_member"("id"));



CREATE POLICY "read own profile" ON "public"."users" FOR SELECT USING (("auth"."uid"() = "id"));



CREATE POLICY "update expenses" ON "public"."expenses" FOR UPDATE USING ((("auth"."uid"() = "paid_by") OR "public"."is_group_admin"("group_id"))) WITH CHECK ((("auth"."uid"() = "paid_by") OR "public"."is_group_admin"("group_id")));



CREATE POLICY "update own profile" ON "public"."users" FOR UPDATE USING (("auth"."uid"() = "id")) WITH CHECK (("auth"."uid"() = "id"));



CREATE POLICY "update splits" ON "public"."expense_splits" FOR UPDATE USING ((("user_id" = "auth"."uid"()) OR (EXISTS ( SELECT 1
   FROM "public"."expenses" "e"
  WHERE (("e"."id" = "expense_splits"."expense_id") AND ("e"."paid_by" = "auth"."uid"())))))) WITH CHECK ((("user_id" = "auth"."uid"()) OR (EXISTS ( SELECT 1
   FROM "public"."expenses" "e"
  WHERE (("e"."id" = "expense_splits"."expense_id") AND ("e"."paid_by" = "auth"."uid"()))))));



CREATE POLICY "view expenses" ON "public"."expenses" FOR SELECT USING ("public"."is_group_member"("group_id"));



CREATE POLICY "view invites" ON "public"."group_invites" FOR SELECT USING ("public"."is_group_member"("group_id"));



CREATE POLICY "view membership if member" ON "public"."group_members" FOR SELECT USING ("public"."is_group_member"("group_id"));



CREATE POLICY "view splits" ON "public"."expense_splits" FOR SELECT USING ((EXISTS ( SELECT 1
   FROM "public"."expenses" "e"
  WHERE (("e"."id" = "expense_splits"."expense_id") AND "public"."is_group_member"("e"."group_id")))));





ALTER PUBLICATION "supabase_realtime" OWNER TO "postgres";






ALTER PUBLICATION "supabase_realtime" ADD TABLE ONLY "public"."game_actions";



ALTER PUBLICATION "supabase_realtime" ADD TABLE ONLY "public"."game_player_cards";



ALTER PUBLICATION "supabase_realtime" ADD TABLE ONLY "public"."game_players";



ALTER PUBLICATION "supabase_realtime" ADD TABLE ONLY "public"."game_rounds";



ALTER PUBLICATION "supabase_realtime" ADD TABLE ONLY "public"."game_tables";



GRANT USAGE ON SCHEMA "public" TO "postgres";
GRANT USAGE ON SCHEMA "public" TO "anon";
GRANT USAGE ON SCHEMA "public" TO "authenticated";
GRANT USAGE ON SCHEMA "public" TO "service_role";






















































































































































GRANT ALL ON FUNCTION "public"."handle_new_user"() TO "anon";
GRANT ALL ON FUNCTION "public"."handle_new_user"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."handle_new_user"() TO "service_role";



GRANT ALL ON FUNCTION "public"."is_group_admin"("gid" "uuid") TO "anon";
GRANT ALL ON FUNCTION "public"."is_group_admin"("gid" "uuid") TO "authenticated";
GRANT ALL ON FUNCTION "public"."is_group_admin"("gid" "uuid") TO "service_role";



GRANT ALL ON FUNCTION "public"."is_group_member"("gid" "uuid") TO "anon";
GRANT ALL ON FUNCTION "public"."is_group_member"("gid" "uuid") TO "authenticated";
GRANT ALL ON FUNCTION "public"."is_group_member"("gid" "uuid") TO "service_role";



GRANT ALL ON FUNCTION "public"."is_group_member"("gid" "uuid", "uid" "uuid") TO "anon";
GRANT ALL ON FUNCTION "public"."is_group_member"("gid" "uuid", "uid" "uuid") TO "authenticated";
GRANT ALL ON FUNCTION "public"."is_group_member"("gid" "uuid", "uid" "uuid") TO "service_role";


















GRANT ALL ON TABLE "public"."expense_splits" TO "anon";
GRANT ALL ON TABLE "public"."expense_splits" TO "authenticated";
GRANT ALL ON TABLE "public"."expense_splits" TO "service_role";



GRANT ALL ON TABLE "public"."expenses" TO "anon";
GRANT ALL ON TABLE "public"."expenses" TO "authenticated";
GRANT ALL ON TABLE "public"."expenses" TO "service_role";



GRANT ALL ON TABLE "public"."game_actions" TO "anon";
GRANT ALL ON TABLE "public"."game_actions" TO "authenticated";
GRANT ALL ON TABLE "public"."game_actions" TO "service_role";



GRANT ALL ON TABLE "public"."game_player_cards" TO "anon";
GRANT ALL ON TABLE "public"."game_player_cards" TO "authenticated";
GRANT ALL ON TABLE "public"."game_player_cards" TO "service_role";



GRANT ALL ON TABLE "public"."game_players" TO "anon";
GRANT ALL ON TABLE "public"."game_players" TO "authenticated";
GRANT ALL ON TABLE "public"."game_players" TO "service_role";



GRANT ALL ON TABLE "public"."game_rounds" TO "anon";
GRANT ALL ON TABLE "public"."game_rounds" TO "authenticated";
GRANT ALL ON TABLE "public"."game_rounds" TO "service_role";



GRANT ALL ON TABLE "public"."game_tables" TO "anon";
GRANT ALL ON TABLE "public"."game_tables" TO "authenticated";
GRANT ALL ON TABLE "public"."game_tables" TO "service_role";



GRANT ALL ON TABLE "public"."group_invites" TO "anon";
GRANT ALL ON TABLE "public"."group_invites" TO "authenticated";
GRANT ALL ON TABLE "public"."group_invites" TO "service_role";



GRANT ALL ON TABLE "public"."group_members" TO "anon";
GRANT ALL ON TABLE "public"."group_members" TO "authenticated";
GRANT ALL ON TABLE "public"."group_members" TO "service_role";



GRANT ALL ON TABLE "public"."groups" TO "anon";
GRANT ALL ON TABLE "public"."groups" TO "authenticated";
GRANT ALL ON TABLE "public"."groups" TO "service_role";



GRANT ALL ON TABLE "public"."push_subscriptions" TO "anon";
GRANT ALL ON TABLE "public"."push_subscriptions" TO "authenticated";
GRANT ALL ON TABLE "public"."push_subscriptions" TO "service_role";



GRANT ALL ON TABLE "public"."users" TO "anon";
GRANT ALL ON TABLE "public"."users" TO "authenticated";
GRANT ALL ON TABLE "public"."users" TO "service_role";









ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON SEQUENCES TO "postgres";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON SEQUENCES TO "anon";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON SEQUENCES TO "authenticated";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON SEQUENCES TO "service_role";






ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON FUNCTIONS TO "postgres";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON FUNCTIONS TO "anon";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON FUNCTIONS TO "authenticated";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON FUNCTIONS TO "service_role";






ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON TABLES TO "postgres";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON TABLES TO "anon";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON TABLES TO "authenticated";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON TABLES TO "service_role";































