/**
 * Unconditional admin-permission guards, transcribed from the
 * checkPermissions() calls in each module's src/modules/<Mod>/Api/Admin.php
 * (Phase 5 R2a guard audit; see findings-r2a.md). The seam route consults
 * this table after CSRF enforcement and before invoking the handler,
 * calling requirePermission for each [module, key] pair in order (null key
 * = module-access check only). Conditional guards (invoice deposit checks,
 * promo/mark-paid presence) live inside their handlers, at the point PHP
 * checks them. Handlers with no PHP guard, deletion handlers (which throw
 * before auth), and still-PHP-proxied endpoints have no entry here.
 *
 * Precedence note: PHP validates RequiredParams before the method body, so
 * a call that is BOTH param-invalid AND permission-denied gets the param
 * error from PHP but the permission error from TS. Only that combined case
 * differs; parity and matrix cases use valid params.
 */
import { FbError } from "./dispatch";
import type { CallContext } from "./dispatch";
import { getDb } from "./db";
import { hasPermission, requirePermission } from "./permissions";
import {
  finalizationRequired,
  FINALIZATION_DISPATCHER_MESSAGE,
} from "./modules/cron";

export const ADMIN_GUARDS: Record<string, [string, string | null][]> = {
  "admin/activity/log": [["activity", "manage"]],
  "admin/activity/log_email": [["activity", "manage"]],
  "admin/activity/log_get_list": [["activity", "view"]],
  "admin/antispam/block_ip": [["antispam", "manage"]],
  "admin/antispam/get_blocked_ips": [["antispam", "view"]],
  "admin/antispam/get_config": [["antispam", "view"]],
  "admin/antispam/unblock_ip": [["antispam", "manage"]],
  "admin/cart/staff_basket_add_item": [["order", "manage"]],
  "admin/cart/staff_basket_apply_promo": [["order", "manage"], ["product", "manage_promos"]],
  "admin/cart/staff_basket_checkout": [["order", "manage"]],
  "admin/cart/staff_basket_discard": [["order", "manage"]],
  "admin/cart/staff_basket_get": [["order", "manage"]],
  "admin/cart/staff_basket_remove_item": [["order", "manage"]],
  "admin/cart/staff_basket_remove_promo": [["order", "manage"]],
  "admin/client/balance_add_funds": [["client", "manage_balance"]],
  "admin/client/balance_delete": [["client", "manage_balance"]],
  "admin/client/balance_get_list": [["client", "manage_balance"]],
  "admin/client/batch_delete": [["client", "bulk_delete"]],
  "admin/client/batch_expire_password_reminders": [["client", "delete"]],
  "admin/client/change_password": [["client", "change_password"]],
  "admin/client/create": [["client", "create"]],
  "admin/client/delete": [["client", "delete"]],
  "admin/client/export_csv": [["client", "view"], ["client", "export"]],
  "admin/client/get": [["client", "view"]],
  "admin/client/get_list": [["client", "view"]],
  "admin/client/get_pairs": [["client", "view"]],
  "admin/client/get_statuses": [["client", "view"]],
  "admin/client/group_create": [["client", "manage_groups"]],
  "admin/client/group_delete": [["client", "manage_groups"]],
  "admin/client/group_get": [["client", "manage_groups"]],
  "admin/client/group_get_pairs": [["client", "view"]],
  "admin/client/group_update": [["client", "manage_groups"]],
  "admin/client/login": [["client", "impersonate_login"]],
  "admin/client/login_history_get_list": [["client", "view_login_history"]],
  "admin/client/update": [["client", "edit_profile"]],
  "admin/cron/info": [["cron", "view"]],
  "admin/cron/regenerate_cron_hash": [["cron", "manage"]],
  "admin/cron/run": [["cron", "manage"]],
  "admin/cron/save_settings": [["cron", "manage"]],
  "admin/currency/create": [["currency", "create"]],
  "admin/currency/delete": [["currency", "delete"]],
  "admin/currency/get": [["currency", "view"]],
  "admin/currency/get_default": [["currency", "view"]],
  "admin/currency/get_list": [["currency", "view"]],
  "admin/currency/get_pairs": [["currency", "view"]],
  "admin/currency/is_cron_enabled": [["currency", "view"]],
  "admin/currency/set_default": [["currency", "set_default"]],
  "admin/currency/update": [["currency", "edit"]],
  "admin/currency/update_rates": [["currency", "update_rates"]],
  "admin/custompages/batch_delete": [["custompages", "manage"]],
  "admin/custompages/create": [["custompages", "manage"]],
  "admin/custompages/delete": [["custompages", "manage"]],
  "admin/custompages/get_list": [["custompages", "view"]],
  "admin/custompages/get_page": [["custompages", "view"]],
  "admin/custompages/update": [["custompages", "manage"]],
  "admin/email/batch_delete": [["email", "delete_email_history"]],
  "admin/email/batch_sendmail": [["email", "send_emails"]],
  "admin/email/batch_template_delete": [["email", "manage_templates"]],
  "admin/email/batch_template_disable": [["email", "manage_templates"]],
  "admin/email/batch_template_enable": [["email", "manage_templates"]],
  "admin/email/batch_template_generate": [["email", "manage_templates"]],
  "admin/email/email_delete": [["email", "delete_email_history"]],
  "admin/email/email_get": [["email", "view_email_history"]],
  "admin/email/email_get_list": [["email", "view_email_history"]],
  "admin/email/email_resend": [["email", "send_emails"]],
  "admin/email/get_queue": [["email", "view_email_history"]],
  "admin/email/send": [["email", "send_emails"]],
  "admin/email/send_test": [["email", "send_emails"]],
  "admin/email/template_create": [["email", "manage_templates"]],
  "admin/email/template_delete": [["email", "manage_templates"]],
  "admin/email/template_get": [["email", "view_templates"]],
  "admin/email/template_get_list": [["email", "view_templates"]],
  "admin/email/template_group_add": [["email", "manage_templates"]],
  "admin/email/template_group_get_list": [["email", "view_templates"]],
  "admin/email/template_group_remove": [["email", "manage_templates"]],
  "admin/email/template_render": [["email", "manage_templates"]],
  "admin/email/template_reset": [["email", "manage_templates"]],
  "admin/email/template_send": [["email", "send_emails"]],
  "admin/email/template_update": [["email", "manage_templates"]],
  "admin/email/template_validate_all": [["email", "manage_templates"]],
  "admin/extension/activate": [["extension", "manage_extensions"]],
  "admin/extension/deactivate": [["extension", "manage_extensions"]],
  "admin/extension/get_list": [["extension", "view"]],
  "admin/formbuilder/add_field": [["formbuilder", "manage"]],
  "admin/formbuilder/copy_form": [["formbuilder", "manage"]],
  "admin/formbuilder/create_form": [["formbuilder", "manage"]],
  "admin/formbuilder/delete_field": [["formbuilder", "manage"]],
  "admin/formbuilder/delete_form": [["formbuilder", "manage"]],
  "admin/formbuilder/get_field": [["formbuilder", "view"]],
  "admin/formbuilder/get_form": [["formbuilder", "view"]],
  "admin/formbuilder/get_form_fields": [["formbuilder", "view"]],
  "admin/formbuilder/get_forms": [["formbuilder", "view"]],
  "admin/formbuilder/get_pairs": [["formbuilder", "view"]],
  "admin/formbuilder/update_field": [["formbuilder", "manage"]],
  "admin/formbuilder/update_form_settings": [["formbuilder", "manage"]],
  "admin/invoice/attach_order": [["invoice", "manage_invoices"], ["order", "manage"]],
  "admin/invoice/batch_activate_paid": [["invoice", "manage_invoices"]],
  "admin/invoice/batch_delete": [["invoice", "manage_invoices"]],
  "admin/invoice/batch_delete_subscription": [["invoice", "manage_subscriptions"]],
  "admin/invoice/batch_delete_tax": [["invoice", "manage_tax"]],
  "admin/invoice/batch_delete_transaction": [["invoice", "manage_transactions"]],
  "admin/invoice/batch_generate": [["invoice", "manage_invoices"]],
  "admin/invoice/batch_invoke_due_event": [["invoice", "manage_invoices"]],
  "admin/invoice/batch_pay_with_credits": [["invoice", "manage_invoices"]],
  "admin/invoice/batch_send_reminders": [["invoice", "manage_invoices"]],
  "admin/invoice/cancel": [["invoice", "manage_invoices"]],
  "admin/invoice/debit": [["invoice", "manage_invoices"]],
  "admin/invoice/delete": [["invoice", "manage_invoices"]],
  "admin/invoice/export_csv": [["invoice", "view"], ["invoice", "export"]],
  "admin/invoice/gateway_copy": [["invoice", "manage_gateways"]],
  "admin/invoice/gateway_delete": [["invoice", "manage_gateways"]],
  "admin/invoice/gateway_get": [["invoice", "manage_gateways"]],
  "admin/invoice/gateway_get_available": [["invoice", "manage_gateways"]],
  "admin/invoice/gateway_get_list": [["invoice", "manage_gateways"]],
  "admin/invoice/gateway_get_pairs": [["invoice", "manage_gateways"]],
  "admin/invoice/gateway_install": [["invoice", "manage_gateways"]],
  "admin/invoice/gateway_update": [["invoice", "manage_gateways"]],
  "admin/invoice/get": [["invoice", "view"]],
  "admin/invoice/get_failed_items": [["invoice", "view"]],
  "admin/invoice/get_list": [["invoice", "view"]],
  "admin/invoice/get_statuses": [["invoice", "view"]],
  "admin/invoice/issue": [["invoice", "manage_invoices"]],
  "admin/invoice/item_delete": [["invoice", "manage_invoices"]],
  "admin/invoice/item_requeue": [["invoice", "manage_invoices"]],
  "admin/invoice/journal": [["invoice", "view"]],
  "admin/invoice/mark_as_paid": [["invoice", "manage_invoices"]],
  "admin/invoice/pay_with_credits": [["invoice", "manage_invoices"]],
  "admin/invoice/prepare": [["invoice", "manage_invoices"]],
  "admin/invoice/promo_add": [["invoice", "manage_invoices"], ["product", "manage_promos"]],
  "admin/invoice/promo_remove": [["invoice", "manage_invoices"], ["product", "manage_promos"]],
  "admin/invoice/refund": [["invoice", "manage_invoices"]],
  "admin/invoice/reissue": [["invoice", "manage_invoices"]],
  "admin/invoice/renewal_invoice": [["invoice", "manage_invoices"]],
  "admin/invoice/send_reminder": [["invoice", "manage_invoices"]],
  "admin/invoice/subscription_create": [["invoice", "manage_subscriptions"]],
  "admin/invoice/subscription_delete": [["invoice", "manage_subscriptions"]],
  "admin/invoice/subscription_get": [["invoice", "manage_subscriptions"]],
  "admin/invoice/subscription_get_list": [["invoice", "manage_subscriptions"]],
  "admin/invoice/subscription_update": [["invoice", "manage_subscriptions"]],
  "admin/invoice/tax_create": [["invoice", "manage_tax"]],
  "admin/invoice/tax_delete": [["invoice", "manage_tax"]],
  "admin/invoice/tax_get": [["invoice", "manage_tax"]],
  "admin/invoice/tax_get_list": [["invoice", "manage_tax"]],
  "admin/invoice/tax_update": [["invoice", "manage_tax"]],
  "admin/invoice/transaction_approve": [["invoice", "manage_transactions"]],
  "admin/invoice/transaction_claim_for_processing": [["invoice", "manage_transactions"]],
  "admin/invoice/transaction_create": [["invoice", "manage_transactions"]],
  "admin/invoice/transaction_delete": [["invoice", "manage_transactions"]],
  "admin/invoice/transaction_gateway_statuses": [["invoice", "view"]],
  "admin/invoice/transaction_get": [["invoice", "manage_transactions"]],
  "admin/invoice/transaction_get_list": [["invoice", "manage_transactions"]],
  "admin/invoice/transaction_get_statuses": [["invoice", "view"]],
  "admin/invoice/transaction_get_statuses_pairs": [["invoice", "view"]],
  "admin/invoice/transaction_process": [["invoice", "manage_transactions"]],
  "admin/invoice/transaction_process_all": [["invoice", "manage_transactions"]],
  "admin/invoice/transaction_statuses": [["invoice", "view"]],
  "admin/invoice/transaction_types": [["invoice", "view"]],
  "admin/invoice/transaction_update": [["invoice", "manage_transactions"]],
  "admin/invoice/update": [["invoice", "manage_invoices"]],
  "admin/massmailer/copy": [["massmailer", "create_and_edit"]],
  "admin/massmailer/create": [["massmailer", "create_and_edit"]],
  "admin/massmailer/delete": [["massmailer", "delete"]],
  "admin/massmailer/get": [["massmailer", "view"]],
  "admin/massmailer/get_list": [["massmailer", "view"]],
  "admin/massmailer/get_test_client": [["massmailer", "view"]],
  "admin/massmailer/preview": [["massmailer", "view"]],
  "admin/massmailer/receivers": [["massmailer", "view"]],
  "admin/massmailer/send": [["massmailer", "send"]],
  "admin/massmailer/send_test": [["massmailer", "send"]],
  "admin/massmailer/update": [["massmailer", "create_and_edit"]],
  "admin/news/batch_delete": [["news", "manage"]],
  "admin/news/create": [["news", "manage"]],
  "admin/news/delete": [["news", "manage"]],
  "admin/news/get": [["news", "view"]],
  "admin/news/get_list": [["news", "view"]],
  "admin/news/update": [["news", "manage"]],
  "admin/notification/add": [["notification", "manage"]],
  "admin/notification/delete": [["notification", "manage"]],
  "admin/notification/delete_all": [["notification", "manage"]],
  "admin/notification/get": [["notification", "view"]],
  "admin/notification/get_list": [["notification", "view"]],
  "admin/order/activate": [["order", "manage"]],
  "admin/order/addons": [["order", "view"]],
  "admin/order/batch_cancel_suspended": [["order", "manage"]],
  "admin/order/batch_cancel_unpaid": [["order", "manage"]],
  "admin/order/batch_delete": [["order", "manage"]],
  "admin/order/batch_send_suspension_warnings": [["order", "manage"]],
  "admin/order/batch_suspend_expired": [["order", "manage"]],
  "admin/order/can_cancel_at_period_end": [["order", "view"]],
  "admin/order/cancel": [["order", "manage"]],
  "admin/order/create": [["order", "manage"]],
  "admin/order/delete": [["order", "manage"]],
  "admin/order/export_csv": [["order", "view"], ["order", "export"]],
  "admin/order/get": [["order", "view"]],
  "admin/order/get_invoice_options": [["order", "view"]],
  "admin/order/get_list": [["order", "view"]],
  "admin/order/get_status_pairs": [["order", "view"]],
  "admin/order/get_statuses": [["order", "view"]],
  "admin/order/renew": [["order", "manage"]],
  "admin/order/service": [["order", "view"]],
  "admin/order/status_history_add": [["order", "manage"]],
  "admin/order/status_history_delete": [["order", "manage"]],
  "admin/order/status_history_get_list": [["order", "view"]],
  "admin/order/suspend": [["order", "manage"]],
  "admin/order/uncancel": [["order", "manage"]],
  "admin/order/unsuspend": [["order", "manage"]],
  "admin/order/update": [["order", "manage"]],
  "admin/order/update_config": [["order", "manage"]],
  "admin/product/addon_create": [["product", "manage_products"]],
  "admin/product/addon_delete": [["product", "manage_products"]],
  "admin/product/addon_get": [["product", "view"]],
  "admin/product/addon_get_pairs": [["product", "view"]],
  "admin/product/addon_update": [["product", "manage_products"]],
  "admin/product/category_create": [["product", "manage_categories"]],
  "admin/product/category_delete": [["product", "manage_categories"]],
  "admin/product/category_get": [["product", "manage_categories"]],
  "admin/product/category_get_list": [["product", "view"]],
  "admin/product/category_get_pairs": [["product", "view"]],
  "admin/product/category_update": [["product", "manage_categories"]],
  "admin/product/category_update_priority": [["product", "manage_categories"]],
  "admin/product/delete": [["product", "manage_products"]],
  "admin/product/get": [["product", "view"]],
  "admin/product/get_list": [["product", "view"]],
  "admin/product/get_pairs": [["product", "view"]],
  "admin/product/get_types": [["product", "view"]],
  "admin/product/prepare": [["product", "manage_products"]],
  "admin/product/promo_create": [["product", "manage_promos"]],
  "admin/product/promo_delete": [["product", "manage_promos"]],
  "admin/product/promo_duplicate": [["product", "manage_promos"]],
  "admin/product/promo_get": [["product", "view"]],
  "admin/product/promo_get_list": [["product", "view"]],
  "admin/product/promo_redemption_get_list": [["product", "view"], ["client", "view"], ["order", "view"], ["invoice", "view"]],
  "admin/product/promo_update": [["product", "manage_promos"]],
  "admin/product/update": [["product", "manage_products"]],
  "admin/product/update_config": [["product", "manage_products"]],
  "admin/product/update_priority": [["product", "manage_products"]],
  "admin/profile/api_key_reset": [["client", "manage_api_keys"]],
  "admin/redirect/create": [["redirect", "create_and_edit"]],
  "admin/redirect/delete": [["redirect", "delete"]],
  "admin/redirect/get": [["redirect", "view"]],
  "admin/redirect/get_list": [["redirect", "view"]],
  "admin/redirect/update": [["redirect", "create_and_edit"]],
  "admin/security/list_checks": [["security", "view"]],
  "admin/security/ip_lookup": [["security", "view"]],
  "admin/security/run_check": [["security", "run_checks"]],
  "admin/security/run_checks": [["security", "run_checks"]],
  "admin/security/rate_limit_get_list": [["security", "view"]],
  "admin/security/rate_limit_reset_all": [["security", "manage_rate_limits"]],
  "admin/security/rate_limit_reset_ip": [["security", "manage_rate_limits"]],
  "admin/security/rate_limit_status": [["security", "view"]],
  "admin/seo/info": [["seo", "view"]],
  "admin/seo/ping_all": [["seo", "manage"]],
  "admin/serviceapikey/reset": [["serviceapikey", "manage"]],
  "admin/serviceapikey/update": [["serviceapikey", "manage"]],
  "admin/servicecustom/update": [["servicecustom", "manage"]],
  // R4d: the magic __call handler is gated on the same key PHP's
  // __call body checks (servicecustom/manage); the route enforces
  // this entry when it falls back to the magic handler.
  "admin/servicecustom/__call": [["servicecustom", "manage"]],
  "admin/servicedomain/batch_sync_expiration_dates": [["servicedomain", "manage_domains"]],
  "admin/servicedomain/disable_privacy_protection": [["servicedomain", "manage_domains"]],
  "admin/servicedomain/enable_privacy_protection": [["servicedomain", "manage_domains"]],
  "admin/servicedomain/get_transfer_code": [["servicedomain", "manage_domains"]],
  "admin/servicedomain/lock": [["servicedomain", "manage_domains"]],
  "admin/servicedomain/registrar_copy": [["servicedomain", "manage_registrars"]],
  "admin/servicedomain/registrar_delete": [["servicedomain", "manage_registrars"]],
  "admin/servicedomain/registrar_get": [["servicedomain", "manage_registrars"]],
  "admin/servicedomain/registrar_get_available": [["servicedomain", "manage_registrars"]],
  "admin/servicedomain/registrar_get_list": [["servicedomain", "manage_registrars"]],
  "admin/servicedomain/registrar_get_pairs": [["servicedomain", "manage_registrars"]],
  "admin/servicedomain/registrar_install": [["servicedomain", "manage_registrars"]],
  "admin/servicedomain/registrar_update": [["servicedomain", "manage_registrars"]],
  "admin/servicedomain/sync": [["servicedomain", "manage_domains"]],
  "admin/servicedomain/tld_create": [["servicedomain", "manage_tlds"]],
  "admin/servicedomain/tld_delete": [["servicedomain", "manage_tlds"]],
  "admin/servicedomain/tld_get": [["servicedomain", "manage_tlds"]],
  "admin/servicedomain/tld_get_id": [["servicedomain", "manage_tlds"]],
  "admin/servicedomain/tld_get_list": [["servicedomain", "manage_tlds"]],
  "admin/servicedomain/tld_update": [["servicedomain", "manage_tlds"]],
  "admin/servicedomain/unlock": [["servicedomain", "manage_domains"]],
  "admin/servicedomain/update": [["servicedomain", "manage_domains"]],
  "admin/servicedomain/update_contacts": [["servicedomain", "manage_domains"]],
  "admin/servicedomain/update_nameservers": [["servicedomain", "manage_domains"]],
  "admin/servicedownloadable/config_save": [["servicedownloadable", "manage"]],
  "admin/servicedownloadable/file_delete": [["servicedownloadable", "manage"]],
  "admin/servicedownloadable/file_update": [["servicedownloadable", "manage"]],
  "admin/servicedownloadable/order_file_delete": [["servicedownloadable", "manage"]],
  "admin/servicedownloadable/send_file": [["servicedownloadable", "manage"]],
  "admin/servicedownloadable/send_order_file": [["servicedownloadable", "manage"]],
  "admin/servicedownloadable/update": [["servicedownloadable", "manage"]],
  "admin/servicedownloadable/upload": [["servicedownloadable", "manage"]],
  "admin/servicehosting/account_get_list": [["servicehosting", "view_servers"]],
  "admin/servicehosting/change_domain": [["servicehosting", "manage_accounts"]],
  "admin/servicehosting/change_ip": [["servicehosting", "manage_accounts"]],
  "admin/servicehosting/change_password": [["servicehosting", "manage_accounts"]],
  "admin/servicehosting/change_plan": [["servicehosting", "manage_accounts"]],
  "admin/servicehosting/change_username": [["servicehosting", "manage_accounts"]],
  "admin/servicehosting/hp_create": [["servicehosting", "manage_plans"]],
  "admin/servicehosting/hp_delete": [["servicehosting", "manage_plans"]],
  "admin/servicehosting/hp_get": [["servicehosting", "manage_plans"]],
  "admin/servicehosting/hp_get_list": [["servicehosting", "manage_plans"]],
  "admin/servicehosting/hp_get_pairs": [["servicehosting", "manage_plans"]],
  "admin/servicehosting/hp_update": [["servicehosting", "manage_plans"]],
  "admin/servicehosting/manager_get_pairs": [["servicehosting", "view_servers"]],
  "admin/servicehosting/server_create": [["servicehosting", "manage_servers"]],
  "admin/servicehosting/server_delete": [["servicehosting", "manage_servers"]],
  "admin/servicehosting/server_get": [["servicehosting", "view_servers"]],
  "admin/servicehosting/server_get_list": [["servicehosting", "view_servers"]],
  "admin/servicehosting/server_get_pairs": [["servicehosting", "view_servers"]],
  "admin/servicehosting/server_test_connection": [["servicehosting", "manage_servers"]],
  "admin/servicehosting/server_update": [["servicehosting", "manage_servers"]],
  "admin/servicehosting/sync": [["servicehosting", "manage_accounts"]],
  "admin/servicehosting/update": [["servicehosting", "manage_accounts"]],
  "admin/servicelicense/plugin_get_pairs": [["servicelicense", "manage"]],
  "admin/servicelicense/reset": [["servicelicense", "manage"]],
  "admin/servicelicense/update": [["servicelicense", "manage"]],
  "admin/staff/admin_group_get_list": [["staff", "manage_groups"]],
  "admin/staff/change_password": [["staff", "reset_staff_password"]],
  "admin/staff/create": [["staff", "create_and_edit_staff"]],
  "admin/staff/delete": [["staff", "delete_staff"]],
  "admin/staff/get": [["staff", "view"]],
  "admin/staff/get_list": [["staff", "view"]],
  "admin/staff/get_pairs": [["staff", "view"]],
  "admin/staff/group_create": [["staff", "manage_groups"]],
  "admin/staff/group_delete": [["staff", "manage_groups"]],
  "admin/staff/group_get": [["staff", "manage_groups"]],
  "admin/staff/group_get_list": [["staff", "manage_groups"]],
  "admin/staff/group_get_pairs": [["staff", "view"]],
  "admin/staff/group_member_add": [["staff", "manage_groups"]],
  "admin/staff/group_member_get_list": [["staff", "manage_groups"]],
  "admin/staff/group_member_remove": [["staff", "manage_groups"]],
  "admin/staff/group_update": [["staff", "manage_groups"]],
  "admin/staff/login_history_get": [["staff", "manage_settings"]],
  "admin/staff/login_history_get_list": [["staff", "manage_settings"]],
  "admin/staff/update": [["staff", "create_and_edit_staff"]],
  "admin/stats/client_countries": [["stats", "view"]],
  "admin/stats/get_clients": [["stats", "view"]],
  "admin/stats/get_income": [["stats", "view"]],
  "admin/stats/get_income_vs_refunds": [["stats", "view"]],
  "admin/stats/get_invoices": [["stats", "view"]],
  "admin/stats/get_orders": [["stats", "view"]],
  "admin/stats/get_orders_statuses": [["stats", "view"]],
  "admin/stats/get_product_sales": [["stats", "view"]],
  "admin/stats/get_product_summary": [["stats", "view"]],
  "admin/stats/get_refunds": [["stats", "view"]],
  "admin/stats/get_summary": [["stats", "view"]],
  "admin/stats/get_summary_income": [["stats", "view"]],
  "admin/stats/get_tickets": [["stats", "view"]],
  "admin/stats/sales_countries": [["stats", "view"]],
  "admin/support/batch_delete": [["support", "manage_tickets"]],
  "admin/support/batch_ticket_auto_close": [["support", "manage_tickets"]],
  "admin/support/canned_category_create": [["support", "manage_canned"]],
  "admin/support/canned_category_delete": [["support", "manage_canned"]],
  "admin/support/canned_category_get": [["support", "view"]],
  "admin/support/canned_category_pairs": [["support", "view"]],
  "admin/support/canned_category_update": [["support", "manage_canned"]],
  "admin/support/canned_create": [["support", "manage_canned"]],
  "admin/support/canned_delete": [["support", "manage_canned"]],
  "admin/support/canned_get": [["support", "view"]],
  "admin/support/canned_get_list": [["support", "view"]],
  "admin/support/canned_pairs": [["support", "view"]],
  "admin/support/canned_update": [["support", "manage_canned"]],
  "admin/support/helpdesk_create": [["support", "manage_helpdesk"]],
  "admin/support/helpdesk_delete": [["support", "manage_helpdesk"]],
  "admin/support/helpdesk_get": [["support", "view"]],
  "admin/support/helpdesk_get_list": [["support", "view"]],
  "admin/support/helpdesk_get_pairs": [["support", "view"]],
  "admin/support/helpdesk_update": [["support", "manage_helpdesk"]],
  "admin/support/kb_article_create": [["support", "manage_kb"]],
  "admin/support/kb_article_delete": [["support", "manage_kb"]],
  "admin/support/kb_article_get": [["support", "view"]],
  "admin/support/kb_article_get_list": [["support", "view"]],
  "admin/support/kb_article_update": [["support", "manage_kb"]],
  "admin/support/kb_category_create": [["support", "manage_kb"]],
  "admin/support/kb_category_delete": [["support", "manage_kb"]],
  "admin/support/kb_category_get": [["support", "view"]],
  "admin/support/kb_category_get_list": [["support", "view"]],
  "admin/support/kb_category_get_pairs": [["support", "view"]],
  "admin/support/kb_category_update": [["support", "manage_kb"]],
  "admin/support/note_create": [["support", "manage_tickets"]],
  "admin/support/note_delete": [["support", "manage_tickets"]],
  "admin/support/task_complete": [["support", "manage_tickets"]],
  "admin/support/ticket_close": [["support", "manage_tickets"]],
  "admin/support/ticket_create": [["support", "manage_tickets"]],
  "admin/support/ticket_delete": [["support", "manage_tickets"]],
  "admin/support/ticket_get": [["support", "view"]],
  "admin/support/ticket_get_list": [["support", "view"]],
  "admin/support/ticket_get_statuses": [["support", "view"]],
  "admin/support/ticket_message_history_get_list": [["support", "view"]],
  "admin/support/ticket_message_update": [["support", "manage_tickets"]],
  "admin/support/ticket_reply": [["support", "manage_tickets"]],
  "admin/support/ticket_update": [["support", "manage_tickets"]],
  "admin/system/get_params": [["system", "manage_settings"]],
  "admin/theme/get": [["theme", "view"]],
  "admin/theme/get_admin_list": [["theme", "view"]],
  "admin/theme/get_current": [["theme", "view"]],
  "admin/theme/get_list": [["theme", "view"]],
  "admin/system/update_params": [["system", "update_params"]],
  // R5a: permission keys are PHP's, including the pinned asymmetry —
  // update_localization_settings uses update_params, NOT manage_settings.
  "admin/system/localization_settings": [["system", "manage_settings"]],
  "admin/system/update_localization_settings": [["system", "update_params"]],
  "admin/system/error_reporting_enabled": [["system", "view"]],
  "admin/system/toggle_error_reporting": [["system", "toggle_error_reporting"]],
  "admin/system/last_error_reporting_change": [["system", "view"]],
  "admin/system/instance_id": [["system", "view"]],
  "admin/widgets/list": [["widgets", "view"]],
  "admin/widgets/rebuild": [["widgets", "manage"]],
};

export async function enforceAdminGuards(ctx: CallContext, role: string, module: string, method: string) {
  const guards = ADMIN_GUARDS[`${role}/${module}/${method}`];
  if (!guards) return;
  for (const [mod, key] of guards) await requirePermission(ctx, mod, key);
}

/**
 * Core modules, from FOSSBilling\\Module::CORE_MODULES. The dispatcher
 * activation gate (715) passes core modules unconditionally; any other
 * module must have an installed extension row.
 */
export const CORE_MODULES = new Set([
  "api", "activity", "antispam", "cart", "client", "cron", "currency", "email", "extension",
  "index", "invoice", "order", "page", "product", "profile", "security", "servicecustom",
  "servicedomain", "servicedownloadable", "servicehosting", "servicelicense", "staff", "stats",
  "support", "system", "theme", "orderbutton", "formbuilder", "widgets",
]);

async function isModuleActive(module: string): Promise<boolean> {
  if (CORE_MODULES.has(module)) return true;
  const row = await getDb()
    .prepare("SELECT 1 AS x FROM extension WHERE type = ? AND name = ? AND status = ? LIMIT 1")
    .get("mod", module, "installed") as { x: number } | undefined;
  return !!row;
}

/**
 * PHP's UpdateFinalization::ALLOWED_ADMIN_API_CALLS, verbatim
 * (src/library/FOSSBilling/UpdateFinalization.php). These are the
 * ONLY admin calls the Api Controller lets through while
 * finalization is required. NOTE: admin/cron/run is NOT in the set —
 * it 503s with the dispatcher message, like every other non-allowed
 * admin call (its handler-level check stays as a backup, but the
 * gate above now fires first). The three system/* entries are
 * removed endpoints in TS (REMOVED_SYSTEM_ADMIN), so on TS they
 * answer the removal error rather than executing; only
 * profile/logout is live on both stacks. That removal is a settled
 * R1 decision, not part of C-F5 — the freeze invariant (no admin
 * mutation while pending) still holds for them, with a different
 * error envelope.
 */
export const ALLOWED_ADMIN_FINALIZATION_CALLS = new Set([
  "system_update_finalization_status",
  "system_finalize_update",
  "system_complete_update_finalization",
  "profile_logout",
]);

/**
 * PHP's UpdateFinalization::isAdminApiCallAllowed($class, $method):
 * $call = str_starts_with($method, $class . '_') ? $method
 * : "{$class}_{$method}"; in_array($call, ALLOWED, true). The seam
 * passes the bare method here, so the join is normally just
 * `${module}_${method}`; the prefix branch mirrors PHP line for
 * line for callers that pass an already-joined method.
 */
export function isAdminApiCallAllowed(module: string, method: string): boolean {
  const call = method.startsWith(`${module}_`) ? method : `${module}_${method}`;
  return ALLOWED_ADMIN_FINALIZATION_CALLS.has(call);
}

/**
 * Dispatcher-level gates (Api\\Dispatcher::dispatchWithArguments),
 * consulted by the seam route after CSRF and before the handler, in
 * PHP's order:
 *  0. Finalization (503) — admin role only: while finalization is
 *     required, EVERY admin call NOT in
 *     UpdateFinalization::ALLOWED_ADMIN_API_CALLS gets the dispatcher
 *     message (Api\\Controller\\Client::checkUpdateFinalization,
 *     which runs before the dispatcher). This precedes activation
 *     (715) exactly as on PHP: a non-allowed call to a non-installed
 *     module 503s, it does not 715. (C-F5: previously only
 *     admin/cron/run was gated, inside its own handler.)
 *  1. Identity (201) — the API controller authenticates before the
 *     dispatcher runs, so an unauthenticated caller gets 201 even for
 *     a non-installed module. (Checked first here because the seam
 *     route performs auth before the gates; the 503 in step 0 only
 *     fires for an authenticated admin, as on PHP.)
 *  2. Activation (715) — every role: `FOSSBilling module <mod> is
 *     not installed/activated` for non-core, non-installed modules.
 *  3. Admin module access (725) — admin role only:
 *     `You do not have access to the <mod> module` when
 *     hasPermission(identity, module) is false. This fires before the
 *     method body, so it also gates is_allowed and get_navigation
 *     themselves, and every unguarded endpoint. SKIPPED for an
 *     allowed finalization call while finalization is required
 *     (Api\\Dispatcher::isAllowedAdminFinalizationCall) — the
 *     finalization flow must work even when permission data is stale.
 *  4. Method guards (403) — the ADMIN_GUARDS table above.
 * Precedence note, as with the method guards: PHP validates
 * RequiredParams between gates 3 and 4, so a call that is BOTH
 * param-invalid AND method-denied gets the param error from PHP but
 * the 403 from TS. Only that combined case differs.
 */
export async function enforceDispatcherGates(ctx: CallContext, role: string, module: string, method: string) {
  if (role === "admin" && !ctx.session?.admin) throw new FbError("Authentication Failed", 201);
  if (role === "client" && !ctx.session?.client) throw new FbError("Authentication Failed", 201);
  // C-F5: the finalization gate is dispatcher-level, not per-handler.
  // PHP's Api Controller 503s here, before activation/module-access,
  // so the check sits before isModuleActive below.
  const pendingFinalization = role === "admin" && finalizationRequired();
  if (pendingFinalization && !isAdminApiCallAllowed(module, method)) {
    throw new FbError(FINALIZATION_DISPATCHER_MESSAGE, 503);
  }
  if (!await isModuleActive(module)) {
    throw new FbError(`FOSSBilling module ${module} is not installed/activated`, 715);
  }
  if (role === "admin") {
    const adminId = ctx.session!.admin!.id;
    // Dispatcher bypass: an allowed finalization call skips the
    // module-access check while finalization is required (PHP
    // Dispatcher::dispatchWithArguments / isAllowedAdminFinalizationCall).
    const finalizationBypass = pendingFinalization && isAdminApiCallAllowed(module, method);
    if (!finalizationBypass && !await hasPermission(adminId, module)) {
      throw new FbError(`You do not have access to the ${module} module`, 725);
    }
  }
  await enforceAdminGuards(ctx, role, module, method);
}
