ALTER TYPE "public"."modo_pedido" ADD VALUE 'balcao';--> statement-breakpoint
ALTER TABLE "restaurantes" ADD COLUMN "atende_balcao" boolean DEFAULT false NOT NULL;