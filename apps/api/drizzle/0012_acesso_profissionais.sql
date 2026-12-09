ALTER TYPE "public"."papel_usuario" ADD VALUE 'funcionario';--> statement-breakpoint
ALTER TABLE "funcionarios" ADD COLUMN "usuario_id" uuid;--> statement-breakpoint
ALTER TABLE "restaurantes" ADD COLUMN "permissoes_cargos" jsonb;--> statement-breakpoint
ALTER TABLE "funcionarios" ADD CONSTRAINT "funcionarios_usuario_id_usuarios_id_fk" FOREIGN KEY ("usuario_id") REFERENCES "public"."usuarios"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "funcionarios" ADD CONSTRAINT "funcionarios_usuario_id_unique" UNIQUE("usuario_id");