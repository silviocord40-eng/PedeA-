ALTER TYPE "public"."modo_pedido" ADD VALUE 'retirada';--> statement-breakpoint
ALTER TABLE "restaurantes" ADD COLUMN "slug" text;--> statement-breakpoint
ALTER TABLE "restaurantes" ADD COLUMN "aceita_retirada" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "restaurantes" ADD COLUMN "tempo_entrega_min" integer DEFAULT 40 NOT NULL;--> statement-breakpoint
ALTER TABLE "restaurantes" ADD COLUMN "tempo_entrega_max" integer DEFAULT 60 NOT NULL;--> statement-breakpoint
ALTER TABLE "restaurantes" ADD COLUMN "tempo_retirada_min" integer DEFAULT 15 NOT NULL;--> statement-breakpoint
ALTER TABLE "restaurantes" ADD COLUMN "tempo_retirada_max" integer DEFAULT 25 NOT NULL;--> statement-breakpoint
ALTER TABLE "restaurantes" ADD CONSTRAINT "restaurantes_slug_unique" UNIQUE("slug");--> statement-breakpoint
-- Restaurantes que já existiam ganham um link provisório (o começo do id).
UPDATE "restaurantes" SET "slug" = substr("id"::text, 1, 8) WHERE "slug" IS NULL;