/**
 * Sincronización ADITIVA y SEGURA del esquema PostgreSQL para Lubos Gestión.
 *
 * IMPORTANTE — BASE DE DATOS COMPARTIDA EN SUPABASE:
 * Esta base de datos PostgreSQL es compartida con la aplicación externa "Lubos Chats",
 * cuyas tablas son: users, contacts, conversations, messages, contact_notes, app_config.
 *
 * REGLAS ESTRICTAS DE ESTE SCRIPT:
 * 1. NUNCA ejecuta DROP TABLE, DROP COLUMN, TRUNCATE, DELETE ni reset de esquema.
 * 2. SOLO crea tablas faltantes (CREATE TABLE IF NOT EXISTS), agrega columnas faltantes
 *    (ALTER TABLE ... ADD COLUMN IF NOT EXISTS), índices faltantes (CREATE INDEX IF NOT EXISTS)
 *    y llaves foráneas faltantes únicamente sobre las 23 tablas propias de Lubos Gestión.
 * 3. IGNORA y RESPETA por completo cualquier tabla externa (especialmente las 6 tablas de Lubos Chats).
 * 4. Compatible con Supabase Session Pooler IPv4 (*.pooler.supabase.com:5432) y conexión directa.
 *
 * Uso:
 *   npm run prisma:migrate        -> Crea/actualiza solo lo faltante de forma aditiva (sin borrar nada)
 *   npm run prisma:check          -> Solo lectura: verifica conexión, pooler y tablas existentes
 */

import 'dotenv/config';
import { PrismaClient } from '@prisma/client';
import {
  GESTION_TABLES,
  EXTERNAL_LUBOS_CHATS_TABLES,
  normalizeDatabaseUrlForPooler,
  inspectDatabaseConnectionConfig,
} from '../server/db.ts';

const FORBIDDEN_DDL_PATTERNS = [
  /\bDROP\s+TABLE\b/i,
  /\bDROP\s+SCHEMA\b/i,
  /\bDROP\s+COLUMN\b/i,
  /\bTRUNCATE\b/i,
  /\bDELETE\s+FROM\b/i,
];

function assertSafeAdditiveSql(sql: string): void {
  for (const pattern of FORBIDDEN_DDL_PATTERNS) {
    if (pattern.test(sql)) {
      throw new Error(`Operación destructiva bloqueada por política de seguridad: ${pattern}`);
    }
  }
  for (const extTable of EXTERNAL_LUBOS_CHATS_TABLES) {
    const quotedRe = new RegExp(`"${extTable}"`, 'i');
    const alterOrCreateRe = new RegExp(`\\b(CREATE|ALTER)\\s+TABLE\\s+(IF\\s+NOT\\s+EXISTS\\s+)?["']?${extTable}["']?\\b`, 'i');
    if (quotedRe.test(sql) || alterOrCreateRe.test(sql)) {
      throw new Error(`Bloqueado intento de modificar tabla externa de Lubos Chats: ${extTable}`);
    }
  }
}

const ADDITIVE_STATEMENTS: string[] = [
  // 1. User
  `CREATE TABLE IF NOT EXISTS "User" (
    "id" TEXT NOT NULL,
    "username" TEXT NOT NULL,
    "password_hash" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "role" TEXT NOT NULL DEFAULT 'operador',
    "photo_data_url" TEXT,
    "location_lat" DOUBLE PRECISION,
    "location_lng" DOUBLE PRECISION,
    "location_updated_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "color" TEXT,
    "allowed_panels" TEXT,
    "phone" TEXT,
    "rif_ci" TEXT,
    "bank_info" TEXT,
    "whatsapp_access" BOOLEAN NOT NULL DEFAULT false,
    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
  )`,
  `ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "photo_data_url" TEXT`,
  `ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "location_lat" DOUBLE PRECISION`,
  `ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "location_lng" DOUBLE PRECISION`,
  `ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "location_updated_at" TIMESTAMP(3)`,
  `ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "color" TEXT`,
  `ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "allowed_panels" TEXT`,
  `ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "phone" TEXT`,
  `ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "rif_ci" TEXT`,
  `ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "bank_info" TEXT`,
  `ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "whatsapp_access" BOOLEAN NOT NULL DEFAULT false`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "User_username_key" ON "User"("username")`,

  // 2. Customer
  `CREATE TABLE IF NOT EXISTS "Customer" (
    "id" TEXT NOT NULL,
    "customer_number" INTEGER,
    "name" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "gender" TEXT,
    "order_count" INTEGER NOT NULL DEFAULT 0,
    "saved_locations" JSONB DEFAULT '[]'::jsonb,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Customer_pkey" PRIMARY KEY ("id")
  )`,
  `ALTER TABLE "Customer" ADD COLUMN IF NOT EXISTS "customer_number" INTEGER`,
  `ALTER TABLE "Customer" ADD COLUMN IF NOT EXISTS "gender" TEXT`,
  `ALTER TABLE "Customer" ADD COLUMN IF NOT EXISTS "order_count" INTEGER NOT NULL DEFAULT 0`,
  `ALTER TABLE "Customer" ADD COLUMN IF NOT EXISTS "saved_locations" JSONB DEFAULT '[]'::jsonb`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "Customer_customer_number_key" ON "Customer"("customer_number")`,
  `CREATE INDEX IF NOT EXISTS "Customer_customer_number_idx" ON "Customer"("customer_number")`,

  // 3. Flavor
  `CREATE TABLE IF NOT EXISTS "Flavor" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "price_usd" DOUBLE PRECISION NOT NULL,
    "available" BOOLEAN NOT NULL DEFAULT true,
    "stock" INTEGER NOT NULL DEFAULT 0,
    "stock_unlimited" BOOLEAN NOT NULL DEFAULT false,
    "image" TEXT,
    "description" TEXT,
    "sort_order" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Flavor_pkey" PRIMARY KEY ("id")
  )`,
  `ALTER TABLE "Flavor" ADD COLUMN IF NOT EXISTS "stock_unlimited" BOOLEAN NOT NULL DEFAULT false`,
  `ALTER TABLE "Flavor" ADD COLUMN IF NOT EXISTS "image" TEXT`,
  `ALTER TABLE "Flavor" ADD COLUMN IF NOT EXISTS "description" TEXT`,
  `ALTER TABLE "Flavor" ADD COLUMN IF NOT EXISTS "sort_order" INTEGER`,

  // 4. StockMovement
  `CREATE TABLE IF NOT EXISTS "StockMovement" (
    "id" TEXT NOT NULL,
    "flavor_id" TEXT NOT NULL,
    "flavor_name" TEXT NOT NULL,
    "delta" INTEGER NOT NULL,
    "new_stock" INTEGER NOT NULL,
    "description" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "user_name" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "StockMovement_pkey" PRIMARY KEY ("id")
  )`,

  // 5. Order
  `CREATE TABLE IF NOT EXISTS "Order" (
    "id" TEXT NOT NULL,
    "order_number" TEXT NOT NULL,
    "customer_id" TEXT,
    "customer_name" TEXT NOT NULL,
    "customer_phone" TEXT,
    "customer_gender" TEXT,
    "order_type" TEXT NOT NULL DEFAULT 'delivery',
    "delivery_address" TEXT NOT NULL,
    "lat" DOUBLE PRECISION,
    "lng" DOUBLE PRECISION,
    "delivery_id" TEXT,
    "delivery_name" TEXT,
    "delivery_fee" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "status" TEXT NOT NULL DEFAULT 'pendiente',
    "is_quote" BOOLEAN NOT NULL DEFAULT false,
    "quote_description" TEXT,
    "scheduled_for" TEXT,
    "total_usd" DOUBLE PRECISION NOT NULL,
    "items_total" DOUBLE PRECISION NOT NULL,
    "notes" TEXT,
    "velitas" BOOLEAN NOT NULL DEFAULT false,
    "receiver_name" TEXT,
    "receiver_phone" TEXT,
    "prepared" BOOLEAN NOT NULL DEFAULT false,
    "prepared_at" TIMESTAMP(3),
    "prepared_by_name" TEXT,
    "created_by" TEXT,
    "created_by_name" TEXT,
    "paid_at" TIMESTAMP(3),
    "delivered_at" TIMESTAMP(3),
    "route_polyline" TEXT,
    "route_origin_lat" DOUBLE PRECISION,
    "route_origin_lng" DOUBLE PRECISION,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "wait_for_notice" BOOLEAN NOT NULL DEFAULT false,
    CONSTRAINT "Order_pkey" PRIMARY KEY ("id")
  )`,
  `ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "is_quote" BOOLEAN NOT NULL DEFAULT false`,
  `ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "quote_description" TEXT`,
  `ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "scheduled_for" TEXT`,
  `ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "velitas" BOOLEAN NOT NULL DEFAULT false`,
  `ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "receiver_name" TEXT`,
  `ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "receiver_phone" TEXT`,
  `ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "prepared" BOOLEAN NOT NULL DEFAULT false`,
  `ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "prepared_at" TIMESTAMP(3)`,
  `ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "prepared_by_name" TEXT`,
  `ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "paid_at" TIMESTAMP(3)`,
  `ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "delivered_at" TIMESTAMP(3)`,
  `ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "route_polyline" TEXT`,
  `ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "route_origin_lat" DOUBLE PRECISION`,
  `ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "route_origin_lng" DOUBLE PRECISION`,
  `ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "wait_for_notice" BOOLEAN NOT NULL DEFAULT false`,
  `CREATE INDEX IF NOT EXISTS "Order_status_idx" ON "Order"("status")`,
  `CREATE INDEX IF NOT EXISTS "Order_created_at_idx" ON "Order"("created_at")`,
  `CREATE INDEX IF NOT EXISTS "Order_is_quote_idx" ON "Order"("is_quote")`,
  `CREATE INDEX IF NOT EXISTS "Order_customer_id_idx" ON "Order"("customer_id")`,
  `CREATE INDEX IF NOT EXISTS "Order_delivery_id_idx" ON "Order"("delivery_id")`,
  `CREATE INDEX IF NOT EXISTS "Order_scheduled_for_idx" ON "Order"("scheduled_for")`,

  // 6. OrderItem
  `CREATE TABLE IF NOT EXISTS "OrderItem" (
    "id" TEXT NOT NULL,
    "order_id" TEXT NOT NULL,
    "flavor_id" TEXT NOT NULL,
    "flavor_name" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL,
    "price_usd" DOUBLE PRECISION NOT NULL,
    CONSTRAINT "OrderItem_pkey" PRIMARY KEY ("id")
  )`,
  `CREATE INDEX IF NOT EXISTS "OrderItem_order_id_idx" ON "OrderItem"("order_id")`,
  `DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'OrderItem_order_id_fkey') THEN
      ALTER TABLE "OrderItem" ADD CONSTRAINT "OrderItem_order_id_fkey"
        FOREIGN KEY ("order_id") REFERENCES "Order"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
  END $$`,

  // 7. Notification
  `CREATE TABLE IF NOT EXISTS "Notification" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "order_id" TEXT,
    "message" TEXT NOT NULL,
    "read" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Notification_pkey" PRIMARY KEY ("id")
  )`,

  // 8. DeliveryZone
  `CREATE TABLE IF NOT EXISTS "DeliveryZone" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "polygon" JSONB NOT NULL,
    "delivery_cost_usd" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "color" TEXT NOT NULL DEFAULT '#501122',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "days_of_week" TEXT,
    "description" TEXT,
    "end_time" TEXT,
    "fixed_cost_usd" DOUBLE PRECISION,
    "has_time_restriction" BOOLEAN NOT NULL DEFAULT false,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "multiplier" DOUBLE PRECISION NOT NULL DEFAULT 1.0,
    "priority" INTEGER NOT NULL DEFAULT 0,
    "rule_type" TEXT NOT NULL DEFAULT 'multiplier',
    "start_time" TEXT,
    "surcharge_usd" DOUBLE PRECISION,
    CONSTRAINT "DeliveryZone_pkey" PRIMARY KEY ("id")
  )`,
  `ALTER TABLE "DeliveryZone" ADD COLUMN IF NOT EXISTS "days_of_week" TEXT`,
  `ALTER TABLE "DeliveryZone" ADD COLUMN IF NOT EXISTS "description" TEXT`,
  `ALTER TABLE "DeliveryZone" ADD COLUMN IF NOT EXISTS "end_time" TEXT`,
  `ALTER TABLE "DeliveryZone" ADD COLUMN IF NOT EXISTS "fixed_cost_usd" DOUBLE PRECISION`,
  `ALTER TABLE "DeliveryZone" ADD COLUMN IF NOT EXISTS "has_time_restriction" BOOLEAN NOT NULL DEFAULT false`,
  `ALTER TABLE "DeliveryZone" ADD COLUMN IF NOT EXISTS "is_active" BOOLEAN NOT NULL DEFAULT true`,
  `ALTER TABLE "DeliveryZone" ADD COLUMN IF NOT EXISTS "multiplier" DOUBLE PRECISION NOT NULL DEFAULT 1.0`,
  `ALTER TABLE "DeliveryZone" ADD COLUMN IF NOT EXISTS "priority" INTEGER NOT NULL DEFAULT 0`,
  `ALTER TABLE "DeliveryZone" ADD COLUMN IF NOT EXISTS "rule_type" TEXT NOT NULL DEFAULT 'multiplier'`,
  `ALTER TABLE "DeliveryZone" ADD COLUMN IF NOT EXISTS "start_time" TEXT`,
  `ALTER TABLE "DeliveryZone" ADD COLUMN IF NOT EXISTS "surcharge_usd" DOUBLE PRECISION`,

  // 9. AppSettings
  `CREATE TABLE IF NOT EXISTS "AppSettings" (
    "key" TEXT NOT NULL DEFAULT 'app_settings',
    "exchange_rate_ves" DOUBLE PRECISION DEFAULT 36.5,
    "central_point_url" TEXT,
    "central_point_lat" DOUBLE PRECISION,
    "central_point_lng" DOUBLE PRECISION,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "delivery_driver_pct" DOUBLE PRECISION DEFAULT 85.0,
    "app_subtitle" TEXT DEFAULT 'Gestión y Logística',
    "app_title" TEXT DEFAULT 'Lubo''s Tiramisú',
    "favicon_url" TEXT,
    "font_family" TEXT DEFAULT 'Playfair Display',
    "logo_url" TEXT,
    "primary_color" TEXT DEFAULT '#501122',
    "secondary_color" TEXT DEFAULT '#FBF7F0',
    "bank_logos" JSONB DEFAULT '{}'::jsonb,
    "sales_web_config" JSONB DEFAULT '{}'::jsonb,
    "tracking_enabled" BOOLEAN DEFAULT true,
    "tracking_auto_schedule" BOOLEAN DEFAULT true,
    "tracking_auto_start" TEXT DEFAULT '13:00',
    "tracking_auto_end" TEXT DEFAULT '21:15',
    "store_is_open" BOOLEAN DEFAULT true,
    "store_closed_reason" TEXT DEFAULT '',
    CONSTRAINT "AppSettings_pkey" PRIMARY KEY ("key")
  )`,
  `ALTER TABLE "AppSettings" ADD COLUMN IF NOT EXISTS "delivery_driver_pct" DOUBLE PRECISION DEFAULT 85.0`,
  `ALTER TABLE "AppSettings" ADD COLUMN IF NOT EXISTS "bank_logos" JSONB DEFAULT '{}'::jsonb`,
  `ALTER TABLE "AppSettings" ADD COLUMN IF NOT EXISTS "sales_web_config" JSONB DEFAULT '{}'::jsonb`,
  `ALTER TABLE "AppSettings" ADD COLUMN IF NOT EXISTS "tracking_enabled" BOOLEAN DEFAULT true`,
  `ALTER TABLE "AppSettings" ADD COLUMN IF NOT EXISTS "tracking_auto_schedule" BOOLEAN DEFAULT true`,
  `ALTER TABLE "AppSettings" ADD COLUMN IF NOT EXISTS "tracking_auto_start" TEXT DEFAULT '13:00'`,
  `ALTER TABLE "AppSettings" ADD COLUMN IF NOT EXISTS "tracking_auto_end" TEXT DEFAULT '21:15'`,
  `ALTER TABLE "AppSettings" ADD COLUMN IF NOT EXISTS "store_is_open" BOOLEAN DEFAULT true`,
  `ALTER TABLE "AppSettings" ADD COLUMN IF NOT EXISTS "store_closed_reason" TEXT DEFAULT ''`,

  // 10. WidgetSettings
  `CREATE TABLE IF NOT EXISTS "WidgetSettings" (
    "key" TEXT NOT NULL DEFAULT 'widget_settings',
    "msg_stock_1" TEXT DEFAULT 'Quedan 1',
    "msg_stock_2" TEXT DEFAULT 'Quedan 2',
    "msg_stock_3" TEXT DEFAULT 'Quedan 3',
    "msg_stock_4" TEXT DEFAULT 'Quedan 4',
    "msg_stock_5" TEXT DEFAULT 'Quedan 5',
    "msg_out" TEXT DEFAULT 'Agotados',
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "WidgetSettings_pkey" PRIMARY KEY ("key")
  )`,

  // 11. PushSubscription
  `CREATE TABLE IF NOT EXISTS "PushSubscription" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "endpoint" TEXT NOT NULL,
    "subscription" JSONB NOT NULL,
    CONSTRAINT "PushSubscription_pkey" PRIMARY KEY ("id")
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "PushSubscription_endpoint_key" ON "PushSubscription"("endpoint")`,

  // 12. FinancialAccount
  `CREATE TABLE IF NOT EXISTS "FinancialAccount" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "type" TEXT NOT NULL DEFAULT 'banco_ves',
    "currency" TEXT NOT NULL DEFAULT 'VES',
    "initial_balance" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "account_number" TEXT,
    "bank_name" TEXT,
    "holder_name" TEXT,
    "holder_id" TEXT,
    "color" TEXT NOT NULL DEFAULT '#501122',
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "is_revenue_destination" BOOLEAN NOT NULL DEFAULT false,
    CONSTRAINT "FinancialAccount_pkey" PRIMARY KEY ("id")
  )`,
  `ALTER TABLE "FinancialAccount" ADD COLUMN IF NOT EXISTS "is_revenue_destination" BOOLEAN NOT NULL DEFAULT false`,

  // 13. FinancialSupplier
  `CREATE TABLE IF NOT EXISTS "FinancialSupplier" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "category" TEXT DEFAULT 'materia_prima',
    "phone" TEXT,
    "rif_ci" TEXT,
    "bank_info" TEXT,
    "notes" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "FinancialSupplier_pkey" PRIMARY KEY ("id")
  )`,

  // 14. FinancialMovement
  `CREATE TABLE IF NOT EXISTS "FinancialMovement" (
    "id" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "category" TEXT,
    "concept" TEXT NOT NULL,
    "amount_usd" DOUBLE PRECISION DEFAULT 0,
    "amount_ves" DOUBLE PRECISION DEFAULT 0,
    "exchange_rate" DOUBLE PRECISION,
    "rate_type" TEXT DEFAULT 'manual',
    "origin_account_id" TEXT,
    "dest_account_id" TEXT,
    "recipient_name" TEXT,
    "reference" TEXT,
    "notes" TEXT,
    "movement_date" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by_id" TEXT,
    "created_by_name" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "supplier_id" TEXT,
    "money_register" TEXT DEFAULT 'negocio',
    CONSTRAINT "FinancialMovement_pkey" PRIMARY KEY ("id")
  )`,
  `ALTER TABLE "FinancialMovement" ADD COLUMN IF NOT EXISTS "supplier_id" TEXT`,
  `ALTER TABLE "FinancialMovement" ADD COLUMN IF NOT EXISTS "money_register" TEXT DEFAULT 'negocio'`,
  `CREATE INDEX IF NOT EXISTS "FinancialMovement_type_idx" ON "FinancialMovement"("type")`,
  `CREATE INDEX IF NOT EXISTS "FinancialMovement_category_idx" ON "FinancialMovement"("category")`,
  `CREATE INDEX IF NOT EXISTS "FinancialMovement_movement_date_idx" ON "FinancialMovement"("movement_date")`,
  `CREATE INDEX IF NOT EXISTS "FinancialMovement_origin_account_id_idx" ON "FinancialMovement"("origin_account_id")`,
  `CREATE INDEX IF NOT EXISTS "FinancialMovement_dest_account_id_idx" ON "FinancialMovement"("dest_account_id")`,
  `CREATE INDEX IF NOT EXISTS "FinancialMovement_supplier_id_idx" ON "FinancialMovement"("supplier_id")`,
  `DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'FinancialMovement_dest_account_id_fkey') THEN
      ALTER TABLE "FinancialMovement" ADD CONSTRAINT "FinancialMovement_dest_account_id_fkey"
        FOREIGN KEY ("dest_account_id") REFERENCES "FinancialAccount"("id") ON DELETE SET NULL ON UPDATE CASCADE;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'FinancialMovement_origin_account_id_fkey') THEN
      ALTER TABLE "FinancialMovement" ADD CONSTRAINT "FinancialMovement_origin_account_id_fkey"
        FOREIGN KEY ("origin_account_id") REFERENCES "FinancialAccount"("id") ON DELETE SET NULL ON UPDATE CASCADE;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'FinancialMovement_supplier_id_fkey') THEN
      ALTER TABLE "FinancialMovement" ADD CONSTRAINT "FinancialMovement_supplier_id_fkey"
        FOREIGN KEY ("supplier_id") REFERENCES "FinancialSupplier"("id") ON DELETE SET NULL ON UPDATE CASCADE;
    END IF;
  END $$`,

  // 15. InventoryItem
  `CREATE TABLE IF NOT EXISTS "InventoryItem" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "category" TEXT NOT NULL DEFAULT 'materia_prima',
    "unit" TEXT NOT NULL DEFAULT 'unidades',
    "stock" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "min_stock" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "cost_per_unit" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "deduction_type" TEXT NOT NULL DEFAULT 'manual',
    "sale_trigger_type" TEXT NOT NULL DEFAULT 'per_portion',
    "sale_qty_deduct" DOUBLE PRECISION NOT NULL DEFAULT 1,
    "formula_ingredient_name" TEXT,
    "conversion_factor" DOUBLE PRECISION NOT NULL DEFAULT 1,
    "notes" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "InventoryItem_pkey" PRIMARY KEY ("id")
  )`,

  // 16. InventoryDeductionRule
  `CREATE TABLE IF NOT EXISTS "InventoryDeductionRule" (
    "id" TEXT NOT NULL,
    "inventory_item_id" TEXT NOT NULL,
    "trigger_type" TEXT NOT NULL,
    "product_size" TEXT NOT NULL DEFAULT 'todos',
    "quantity_deduct" DOUBLE PRECISION NOT NULL DEFAULT 1,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "notes" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "InventoryDeductionRule_pkey" PRIMARY KEY ("id")
  )`,
  `DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'InventoryDeductionRule_inventory_item_id_fkey') THEN
      ALTER TABLE "InventoryDeductionRule" ADD CONSTRAINT "InventoryDeductionRule_inventory_item_id_fkey"
        FOREIGN KEY ("inventory_item_id") REFERENCES "InventoryItem"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
  END $$`,

  // 17. InventoryMovement
  `CREATE TABLE IF NOT EXISTS "InventoryMovement" (
    "id" TEXT NOT NULL,
    "inventory_item_id" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "quantity" DOUBLE PRECISION NOT NULL,
    "previous_stock" DOUBLE PRECISION NOT NULL,
    "new_stock" DOUBLE PRECISION NOT NULL,
    "reason" TEXT,
    "reference_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "InventoryMovement_pkey" PRIMARY KEY ("id")
  )`,
  `DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'InventoryMovement_inventory_item_id_fkey') THEN
      ALTER TABLE "InventoryMovement" ADD CONSTRAINT "InventoryMovement_inventory_item_id_fkey"
        FOREIGN KEY ("inventory_item_id") REFERENCES "InventoryItem"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
  END $$`,

  // 18. Recipe
  `CREATE TABLE IF NOT EXISTS "Recipe" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "flavor_id" TEXT,
    "flavor_name" TEXT,
    "yield_qty" DOUBLE PRECISION NOT NULL DEFAULT 1,
    "yield_unit" TEXT NOT NULL DEFAULT 'porciones',
    "notes" TEXT,
    "instructions" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Recipe_pkey" PRIMARY KEY ("id")
  )`,

  // 19. RecipeIngredient
  `CREATE TABLE IF NOT EXISTS "RecipeIngredient" (
    "id" TEXT NOT NULL,
    "recipe_id" TEXT NOT NULL,
    "inventory_item_id" TEXT,
    "quantity" DOUBLE PRECISION NOT NULL,
    "unit" TEXT,
    "notes" TEXT,
    CONSTRAINT "RecipeIngredient_pkey" PRIMARY KEY ("id")
  )`,
  `CREATE INDEX IF NOT EXISTS "RecipeIngredient_recipe_id_idx" ON "RecipeIngredient"("recipe_id")`,
  `CREATE INDEX IF NOT EXISTS "RecipeIngredient_inventory_item_id_idx" ON "RecipeIngredient"("inventory_item_id")`,
  `DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'RecipeIngredient_inventory_item_id_fkey') THEN
      ALTER TABLE "RecipeIngredient" ADD CONSTRAINT "RecipeIngredient_inventory_item_id_fkey"
        FOREIGN KEY ("inventory_item_id") REFERENCES "InventoryItem"("id") ON DELETE SET NULL ON UPDATE CASCADE;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'RecipeIngredient_recipe_id_fkey') THEN
      ALTER TABLE "RecipeIngredient" ADD CONSTRAINT "RecipeIngredient_recipe_id_fkey"
        FOREIGN KEY ("recipe_id") REFERENCES "Recipe"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
  END $$`,

  // 20. ProductionFormula
  `CREATE TABLE IF NOT EXISTS "ProductionFormula" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "flavors" JSONB NOT NULL DEFAULT '["Todos"]'::jsonb,
    "ingredients" JSONB NOT NULL,
    "sort_order" INTEGER DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ProductionFormula_pkey" PRIMARY KEY ("id")
  )`,

  // 21. PagoMovilNotification
  `CREATE TABLE IF NOT EXISTS "PagoMovilNotification" (
    "id" TEXT NOT NULL,
    "bank" TEXT NOT NULL,
    "bank_code" TEXT,
    "amount_ves" DOUBLE PRECISION NOT NULL,
    "reference" TEXT NOT NULL,
    "phone" TEXT,
    "sender_name" TEXT,
    "sender_id" TEXT,
    "raw_text" TEXT,
    "verified" BOOLEAN NOT NULL DEFAULT false,
    "verified_at" TIMESTAMP(3),
    "verified_by" TEXT,
    "verified_source" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "PagoMovilNotification_pkey" PRIMARY KEY ("id")
  )`,
  `ALTER TABLE "PagoMovilNotification" ADD COLUMN IF NOT EXISTS "verified_source" TEXT`,
  `CREATE INDEX IF NOT EXISTS "PagoMovilNotification_created_at_idx" ON "PagoMovilNotification"("created_at")`,
  `CREATE INDEX IF NOT EXISTS "PagoMovilNotification_verified_idx" ON "PagoMovilNotification"("verified")`,

  // 22. DailyProduction
  `CREATE TABLE IF NOT EXISTS "DailyProduction" (
    "id" TEXT NOT NULL,
    "date" TEXT NOT NULL,
    "operator_name" TEXT,
    "preparations" JSONB NOT NULL,
    "products_yield" JSONB NOT NULL,
    "deductions_applied" JSONB,
    "notes" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "DailyProduction_pkey" PRIMARY KEY ("id")
  )`,
  `CREATE INDEX IF NOT EXISTS "DailyProduction_date_idx" ON "DailyProduction"("date")`,

  // 23. DailySalesClose
  `CREATE TABLE IF NOT EXISTS "DailySalesClose" (
    "id" TEXT NOT NULL,
    "date" TEXT NOT NULL,
    "total_orders" INTEGER NOT NULL DEFAULT 0,
    "total_portions" INTEGER NOT NULL DEFAULT 0,
    "insumos_deducted" JSONB NOT NULL,
    "closed_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "closed_by" TEXT DEFAULT 'automático',
    CONSTRAINT "DailySalesClose_pkey" PRIMARY KEY ("id")
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "DailySalesClose_date_key" ON "DailySalesClose"("date")`,
  `CREATE INDEX IF NOT EXISTS "DailySalesClose_date_idx" ON "DailySalesClose"("date")`,
];

async function run() {
  const checkOnly = process.argv.includes('--check');
  const rawUrl = process.env.DATABASE_URL || '';
  if (!rawUrl) {
    console.error('❌ DATABASE_URL no está definida en el entorno.');
    process.exit(1);
  }

  const normalizedUrl = normalizeDatabaseUrlForPooler(rawUrl);
  const connInfo = inspectDatabaseConnectionConfig(normalizedUrl);
  console.log('🔌 Conexión PostgreSQL:', JSON.stringify(connInfo));

  const client = new PrismaClient({
    datasources: { db: { url: normalizedUrl } },
  });

  try {
    await client.$queryRawUnsafe('SELECT 1 AS ok');
    console.log('✅ Conexión a PostgreSQL verificada correctamente.');

    const existingRows = await client.$queryRawUnsafe<Array<{ table_name: string }>>(`
      SELECT table_name
      FROM information_schema.tables
      WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
      ORDER BY table_name
    `);
    const existingSet = new Set(existingRows.map((r) => r.table_name));
    const gestionPresent = GESTION_TABLES.filter((t) => existingSet.has(t));
    const gestionMissing = GESTION_TABLES.filter((t) => !existingSet.has(t));
    const chatsPresent = EXTERNAL_LUBOS_CHATS_TABLES.filter((t) => existingSet.has(t));

    console.log(`📦 Tablas de Lubos Gestión presentes (${gestionPresent.length}/${GESTION_TABLES.length})`);
    if (gestionMissing.length > 0) {
      console.log(`   Faltantes: ${gestionMissing.join(', ')}`);
    }
    console.log(`🛡️ Tablas externas de Lubos Chats detectadas e ignoradas (${chatsPresent.length}): ${chatsPresent.join(', ') || 'ninguna detectada aún'}`);

    if (checkOnly) {
      console.log('ℹ️ Modo solo lectura (--check): no se ejecutó ningún cambio de esquema.');
      return;
    }

    for (const stmt of ADDITIVE_STATEMENTS) {
      assertSafeAdditiveSql(stmt);
      await client.$executeRawUnsafe(stmt);
    }

    console.log('✅ Sincronización aditiva completada sin operaciones destructivas ni cambios en Lubos Chats.');
  } finally {
    await client.$disconnect();
  }
}

run().catch((err) => {
  console.error('❌ Error en safe-sync:', err?.message || err);
  process.exit(1);
});
