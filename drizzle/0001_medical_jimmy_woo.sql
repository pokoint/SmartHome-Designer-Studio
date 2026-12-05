CREATE TABLE `smart_linkages` (
	`id` text PRIMARY KEY NOT NULL,
	`floor_id` text NOT NULL,
	`source_device_id` text NOT NULL,
	`target_device_id` text NOT NULL,
	`linkage_type` text DEFAULT 'automation' NOT NULL,
	`trigger_event` text NOT NULL,
	`action_desc` text NOT NULL,
	`note` text,
	`created_at` text NOT NULL,
	FOREIGN KEY (`floor_id`) REFERENCES `floors`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`source_device_id`) REFERENCES `device_instances`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`target_device_id`) REFERENCES `device_instances`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `idx_smart_linkages_floor_id` ON `smart_linkages` (`floor_id`);--> statement-breakpoint
CREATE INDEX `idx_smart_linkages_source_id` ON `smart_linkages` (`source_device_id`);--> statement-breakpoint
CREATE INDEX `idx_smart_linkages_target_id` ON `smart_linkages` (`target_device_id`);