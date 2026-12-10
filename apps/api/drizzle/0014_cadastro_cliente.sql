ALTER TABLE "pedidos" ADD COLUMN "complemento_entrega" text;--> statement-breakpoint
ALTER TABLE "pedidos" ADD COLUMN "latitude_entrega" double precision;--> statement-breakpoint
ALTER TABLE "pedidos" ADD COLUMN "longitude_entrega" double precision;--> statement-breakpoint
ALTER TABLE "pedidos" ADD COLUMN "telefone_cliente" text;--> statement-breakpoint
ALTER TABLE "usuarios" ADD COLUMN "endereco" text;--> statement-breakpoint
ALTER TABLE "usuarios" ADD COLUMN "complemento" text;--> statement-breakpoint
ALTER TABLE "usuarios" ADD COLUMN "latitude" double precision;--> statement-breakpoint
ALTER TABLE "usuarios" ADD COLUMN "longitude" double precision;