ALTER TABLE "pedidos" ADD COLUMN "distancia_entrega_metros" integer;--> statement-breakpoint
ALTER TABLE "restaurantes" ADD COLUMN "taxa_por_km_centavos" integer;--> statement-breakpoint
ALTER TABLE "restaurantes" ADD COLUMN "distancia_inclusa_metros" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "restaurantes" ADD COLUMN "latitude" double precision;--> statement-breakpoint
ALTER TABLE "restaurantes" ADD COLUMN "longitude" double precision;