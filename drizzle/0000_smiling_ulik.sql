CREATE TABLE `brands` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`website` text,
	`created_at` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `uq_brands_name` ON `brands` (`name`);--> statement-breakpoint
CREATE TABLE `cable_runs` (
	`id` text PRIMARY KEY NOT NULL,
	`floor_id` text NOT NULL,
	`circuit_id` text,
	`from_device_id` text,
	`to_device_id` text,
	`cable_kind` text DEFAULT 'power' NOT NULL,
	`cable_spec` text DEFAULT 'BV-3x2.5' NOT NULL,
	`points_json` text NOT NULL,
	`estimated_length_mm` integer DEFAULT 0 NOT NULL,
	`reserve_length_mm` integer DEFAULT 0 NOT NULL,
	`measured_length_mm` integer,
	`purchase_length_mm` integer DEFAULT 0 NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`floor_id`) REFERENCES `floors`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`circuit_id`) REFERENCES `circuits`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`from_device_id`) REFERENCES `device_instances`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`to_device_id`) REFERENCES `device_instances`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `idx_cable_runs_floor_id` ON `cable_runs` (`floor_id`);--> statement-breakpoint
CREATE TABLE `cad_entities` (
	`id` text PRIMARY KEY NOT NULL,
	`floor_id` text NOT NULL,
	`layer_id` text NOT NULL,
	`entity_type` text NOT NULL,
	`geometry_json` text NOT NULL,
	`style_json` text DEFAULT '{}' NOT NULL,
	`source` text DEFAULT 'manual' NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`floor_id`) REFERENCES `floors`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`layer_id`) REFERENCES `layers`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `idx_cad_entities_floor_id` ON `cad_entities` (`floor_id`);--> statement-breakpoint
CREATE INDEX `idx_cad_entities_layer_id` ON `cad_entities` (`layer_id`);--> statement-breakpoint
CREATE TABLE `circuits` (
	`id` text PRIMARY KEY NOT NULL,
	`floor_id` text NOT NULL,
	`circuit_code` text NOT NULL,
	`name` text NOT NULL,
	`circuit_type` text DEFAULT 'lighting' NOT NULL,
	`wire_spec` text DEFAULT 'BV-3x2.5' NOT NULL,
	`breaker_amps` integer DEFAULT 16 NOT NULL,
	`color_hex` text DEFAULT '#F59E0B' NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`floor_id`) REFERENCES `floors`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `idx_circuits_floor_id` ON `circuits` (`floor_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `uq_circuits_floor_code` ON `circuits` (`floor_id`,`circuit_code`);--> statement-breakpoint
CREATE TABLE `construction_tasks` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`floor_id` text,
	`target_role` text NOT NULL,
	`title` text NOT NULL,
	`content` text NOT NULL,
	`device_instance_id` text,
	`status` text DEFAULT 'pending' NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`floor_id`) REFERENCES `floors`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`device_instance_id`) REFERENCES `device_instances`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `idx_construction_tasks_project_id` ON `construction_tasks` (`project_id`);--> statement-breakpoint
CREATE TABLE `device_instances` (
	`id` text PRIMARY KEY NOT NULL,
	`floor_id` text NOT NULL,
	`room_id` text,
	`layer_id` text,
	`sku_id` text,
	`device_code` text NOT NULL,
	`label` text NOT NULL,
	`symbol_code` text NOT NULL,
	`position_x_mm` real NOT NULL,
	`position_y_mm` real NOT NULL,
	`rotation_deg` real DEFAULT 0 NOT NULL,
	`install_height_mm` integer DEFAULT 1300 NOT NULL,
	`lighting_json` text,
	`snapshot_json` text NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`floor_id`) REFERENCES `floors`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`room_id`) REFERENCES `rooms`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`layer_id`) REFERENCES `layers`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`sku_id`) REFERENCES `product_skus`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `idx_device_instances_floor_id` ON `device_instances` (`floor_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `uq_device_instances_floor_code` ON `device_instances` (`floor_id`,`device_code`);--> statement-breakpoint
CREATE TABLE `drawings` (
	`id` text PRIMARY KEY NOT NULL,
	`floor_id` text NOT NULL,
	`media_asset_id` text,
	`name` text NOT NULL,
	`drawing_type` text DEFAULT 'floorplan' NOT NULL,
	`scale_mm_per_px` real DEFAULT 10 NOT NULL,
	`origin_offset_x_mm` real DEFAULT 0 NOT NULL,
	`origin_offset_y_mm` real DEFAULT 0 NOT NULL,
	`opacity` real DEFAULT 0.85 NOT NULL,
	`pdf_page_number` integer DEFAULT 1 NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`floor_id`) REFERENCES `floors`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`media_asset_id`) REFERENCES `media_assets`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `idx_drawings_floor_id` ON `drawings` (`floor_id`);--> statement-breakpoint
CREATE TABLE `floors` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`name` text NOT NULL,
	`sort_order` integer DEFAULT 1 NOT NULL,
	`elevation_mm` integer DEFAULT 2800 NOT NULL,
	`ceiling_height_mm` integer DEFAULT 2600 NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `idx_floors_project_id` ON `floors` (`project_id`);--> statement-breakpoint
CREATE TABLE `installation_rules` (
	`id` text PRIMARY KEY NOT NULL,
	`model_id` text NOT NULL,
	`rule_name` text NOT NULL,
	`manufacturer_min_mm` integer,
	`design_recommended_mm` integer,
	`measurement_datum` text DEFAULT '完成地面' NOT NULL,
	`basis_note` text,
	`created_at` text NOT NULL,
	FOREIGN KEY (`model_id`) REFERENCES `product_models`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `idx_installation_rules_model_id` ON `installation_rules` (`model_id`);--> statement-breakpoint
CREATE TABLE `layers` (
	`id` text PRIMARY KEY NOT NULL,
	`floor_id` text NOT NULL,
	`code` text NOT NULL,
	`name` text NOT NULL,
	`color_hex` text DEFAULT '#E2E8F0' NOT NULL,
	`line_type` text DEFAULT 'CONTINUOUS' NOT NULL,
	`visible` integer DEFAULT true NOT NULL,
	`locked` integer DEFAULT false NOT NULL,
	`sort_order` integer DEFAULT 1 NOT NULL,
	FOREIGN KEY (`floor_id`) REFERENCES `floors`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `idx_layers_floor_id` ON `layers` (`floor_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `uq_layers_floor_code` ON `layers` (`floor_id`,`code`);--> statement-breakpoint
CREATE TABLE `lighting_scenes` (
	`id` text PRIMARY KEY NOT NULL,
	`floor_id` text NOT NULL,
	`name` text NOT NULL,
	`ambient_preset` text DEFAULT 'night' NOT NULL,
	`device_states_json` text DEFAULT '{}' NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`floor_id`) REFERENCES `floors`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `idx_lighting_scenes_floor_id` ON `lighting_scenes` (`floor_id`);--> statement-breakpoint
CREATE TABLE `media_assets` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text,
	`asset_kind` text NOT NULL,
	`original_name` text NOT NULL,
	`mime_type` text NOT NULL,
	`sha256` text NOT NULL,
	`relative_path` text NOT NULL,
	`byte_size` integer NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `idx_media_assets_project_id` ON `media_assets` (`project_id`);--> statement-breakpoint
CREATE TABLE `network_links` (
	`id` text PRIMARY KEY NOT NULL,
	`floor_id` text NOT NULL,
	`uplink_device_id` text NOT NULL,
	`downlink_device_id` text NOT NULL,
	`port_label` text NOT NULL,
	`vlan_tag` text,
	`poe_power_w` real DEFAULT 0 NOT NULL,
	`link_media` text DEFAULT 'Cat6A' NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`floor_id`) REFERENCES `floors`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`uplink_device_id`) REFERENCES `device_instances`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`downlink_device_id`) REFERENCES `device_instances`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `idx_network_links_floor_id` ON `network_links` (`floor_id`);--> statement-breakpoint
CREATE INDEX `idx_network_links_uplink_id` ON `network_links` (`uplink_device_id`);--> statement-breakpoint
CREATE TABLE `product_models` (
	`id` text PRIMARY KEY NOT NULL,
	`brand_id` text NOT NULL,
	`category` text NOT NULL,
	`model_name` text NOT NULL,
	`symbol_code` text NOT NULL,
	`protocol` text DEFAULT 'Zigbee' NOT NULL,
	`power_mode` text DEFAULT 'L+N' NOT NULL,
	`rated_power_w` real DEFAULT 0 NOT NULL,
	`poe_watts` real DEFAULT 0 NOT NULL,
	`port_count` integer DEFAULT 0 NOT NULL,
	`default_install_height_mm` integer DEFAULT 1300 NOT NULL,
	`default_lighting_json` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`brand_id`) REFERENCES `brands`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `idx_product_models_brand_id` ON `product_models` (`brand_id`);--> statement-breakpoint
CREATE TABLE `product_skus` (
	`id` text PRIMARY KEY NOT NULL,
	`model_id` text NOT NULL,
	`sku_code` text NOT NULL,
	`variant_name` text NOT NULL,
	`unit_price_cny` real DEFAULT 0 NOT NULL,
	`dimensions_mm_json` text DEFAULT '{}' NOT NULL,
	`icon_asset_id` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`model_id`) REFERENCES `product_models`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`icon_asset_id`) REFERENCES `media_assets`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `uq_product_skus_code` ON `product_skus` (`sku_code`);--> statement-breakpoint
CREATE INDEX `idx_product_skus_model_id` ON `product_skus` (`model_id`);--> statement-breakpoint
CREATE TABLE `project_install_overrides` (
	`id` text PRIMARY KEY NOT NULL,
	`device_instance_id` text NOT NULL,
	`rule_name` text NOT NULL,
	`manufacturer_min_mm` integer,
	`design_recommended_mm` integer,
	`project_confirmed_mm` integer,
	`measurement_datum` text DEFAULT '完成地面' NOT NULL,
	`verify_status` text DEFAULT 'pending_verify' NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`device_instance_id`) REFERENCES `device_instances`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `idx_install_overrides_device_id` ON `project_install_overrides` (`device_instance_id`);--> statement-breakpoint
CREATE TABLE `projects` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`client_name` text,
	`address` text,
	`description` text,
	`default_scale_denominator` integer DEFAULT 100 NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `rooms` (
	`id` text PRIMARY KEY NOT NULL,
	`floor_id` text NOT NULL,
	`name` text NOT NULL,
	`room_type` text DEFAULT 'general' NOT NULL,
	`polygon_json` text NOT NULL,
	`area_sqm` real DEFAULT 0 NOT NULL,
	`ceiling_height_mm` integer,
	`fill_color_hex` text DEFAULT '#1E293B' NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`floor_id`) REFERENCES `floors`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `idx_rooms_floor_id` ON `rooms` (`floor_id`);--> statement-breakpoint
CREATE TABLE `switch_bindings` (
	`id` text PRIMARY KEY NOT NULL,
	`floor_id` text NOT NULL,
	`switch_device_id` text NOT NULL,
	`gang_index` integer DEFAULT 1 NOT NULL,
	`target_circuit_id` text,
	`target_device_id` text,
	`control_mode` text DEFAULT 'single_way' NOT NULL,
	`arc_offset_mm` real DEFAULT 300 NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`floor_id`) REFERENCES `floors`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`switch_device_id`) REFERENCES `device_instances`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`target_circuit_id`) REFERENCES `circuits`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`target_device_id`) REFERENCES `device_instances`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `idx_switch_bindings_floor_id` ON `switch_bindings` (`floor_id`);--> statement-breakpoint
CREATE INDEX `idx_switch_bindings_switch_id` ON `switch_bindings` (`switch_device_id`);