import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const source = resolve(root, "packages/contracts/openapi.json");
const jsonTarget = resolve(root, "docs/swagger.json");
const yamlTarget = resolve(root, "docs/swagger.yaml");
const check = process.argv.includes("--check");
const spec = JSON.parse(await readFile(source, "utf8"));
materializeOperations(spec);
const json = `${JSON.stringify(spec, null, 2)}\n`;
const require = createRequire(import.meta.url);
const { dump, load } = require("js-yaml");
const yaml = dump(spec, { noRefs: true, lineWidth: -1, sortKeys: false });

function materializeOperations(document) {
  const components = document.components;
  const requestBodies = components.requestBodies;
  const response = (schema) => ({
    200: { description: "Successful response.", content: { "application/json": { schema: { $ref: `#/components/schemas/${schema}` } } } },
    401: { $ref: "#/components/responses/Error" }, 403: { $ref: "#/components/responses/Error" },
    409: { $ref: "#/components/responses/Error" }, 422: { $ref: "#/components/responses/Error" }
  });
  const mutation = (operationId, body, schema, pathID = false) => ({
    operationId,
    parameters: [
      { $ref: "#/components/parameters/Organization" },
      ...(pathID ? [{ $ref: "#/components/parameters/ID" }] : []),
      { $ref: "#/components/parameters/Idempotency" }
    ],
    requestBody: { $ref: `#/components/requestBodies/${body}` },
    responses: response(schema)
  });
  const typedList = (operationId, schema, search = false, paginated = true) => ({
    operationId,
    parameters: [
      { $ref: "#/components/parameters/Organization" },
      ...(paginated ? [{ $ref: "#/components/parameters/Limit" }, { $ref: "#/components/parameters/Offset" }] : []),
      ...(search ? [{ name: "search", in: "query", schema: { type: "string" } }] : [])
    ],
    responses: {
      200: {
        description: "Successful list response.",
        content: { "application/json": { schema: {
          type: "object", additionalProperties: false, required: ["items"],
          properties: { items: { type: "array", items: { $ref: `#/components/schemas/${schema}` } } }
        } } }
      },
      401: { $ref: "#/components/responses/Error" }, 403: { $ref: "#/components/responses/Error" }, 422: { $ref: "#/components/responses/Error" }
    }
  });
  const pagedList = (operationId, schema, filters = []) => ({
    operationId,
    parameters: [
      { $ref: "#/components/parameters/Organization" },
      { $ref: "#/components/parameters/Limit" },
      { $ref: "#/components/parameters/Offset" },
      ...filters
    ],
    responses: {
      200: {
        description: "Successful paginated list response.",
        content: { "application/json": { schema: {
          type: "object", additionalProperties: false, required: ["items", "next_offset"],
          properties: {
            items: { type: "array", items: { $ref: `#/components/schemas/${schema}` } },
            next_offset: { type: "integer", minimum: 0, nullable: true }
          }
        } } }
      },
      401: { $ref: "#/components/responses/Error" }, 403: { $ref: "#/components/responses/Error" }, 422: { $ref: "#/components/responses/Error" }
    }
  });
  components["x-mutation"] = {
    CreateBranch: mutation("createBranch", "BranchInput", "Branch"),
    CreateLocation: mutation("createLocation", "LocationInput", "Location"),
    CreateProduct: mutation("createProduct", "ProductInput", "Product"),
    CreateSupplier: mutation("createSupplier", "SupplierInput", "Supplier"),
    UpsertSupplierProduct: mutation("upsertSupplierProduct", "SupplierProductInput", "SupplierProduct"),
    CreateApprovalPolicy: mutation("createApprovalPolicy", "ApprovalPolicyInput", "ApprovalPolicy"),
    ReplaceApprovalPolicy: mutation("replaceApprovalPolicy", "ApprovalPolicyEditInput", "ApprovalPolicy", true),
    DeactivateApprovalPolicy: mutation("deactivateApprovalPolicy", "PolicyVersionInput", "ApprovalPolicy", true),
    ReactivateApprovalPolicy: mutation("reactivateApprovalPolicy", "PolicyVersionInput", "ApprovalPolicy", true),
    RequestPurchaseOrderChanges: mutation("requestPurchaseOrderChanges", "RequestChangesInput", "PurchaseOrder", true),
    UpsertMembership: mutation("upsertMembership", "MembershipInput", "MembershipRecord"),
    UpsertTransferPolicy: mutation("upsertTransferPolicy", "TransferPolicyInput", "TransferPolicy"),
    CreateAdjustment: mutation("createAdjustment", "AdjustmentInput", "InventoryBalance"),
    CreateStockCount: mutation("createStockCount", "StockCountInput", "StockCount"),
    ApplyStockCount: mutation("applyStockCount", "EmptyInput", "StockCount", true),
    CancelStockCount: mutation("cancelStockCount", "EmptyInput", "StockCount", true),
    CreateSnapshot: mutation("createInventorySnapshot", "SnapshotInput", "StockCount"),
    ImportSales: mutation("importSales", "SalesImportInput", "SalesImportResult"),
    CreateForecast: mutation("createForecast", "ForecastInput", "ForecastRun"),
    CreateForecastExplanation: mutation("createForecastExplanation", "ForecastInput", "ForecastExplanation"),
    CreateSimulation: mutation("createSimulation", "SimulationInput", "Simulation"),
    CreatePurchaseOrder: mutation("createPurchaseOrder", "PurchaseOrderInput", "PurchaseOrder"),
    EditPurchaseOrder: mutation("editPurchaseOrder", "PurchaseOrderEditInput", "PurchaseOrder", true),
    RecallPurchaseOrder: mutation("recallPurchaseOrder", "RecallInput", "PurchaseOrder", true),
    CreateProductCategory: mutation("createProductCategory", "ProductCategoryInput", "ProductCategory"),
    RenameProductCategory: mutation("renameProductCategory", "ProductCategoryInput", "ProductCategory", true),
    AssignProductCategory: mutation("assignProductCategory", "ProductMetadataInput", "Product", true),
    CreateProductBarcode: mutation("createProductBarcode", "ProductBarcodeInput", "ProductBarcode"),
    CreateProductUnit: mutation("createProductUnit", "ProductUnitInput", "ProductUnit"),
    PurchaseAction: mutation("purchaseOrderAction", "EmptyInput", "PurchaseOrder", true),
    ApprovalDecision: mutation("purchaseOrderDecision", "DecisionRequest", "PurchaseOrder", true),
    ReceivePurchaseOrder: mutation("receivePurchaseOrder", "ReceiptInput", "PurchaseOrder", true),
    CreateTransfer: mutation("createTransfer", "TransferInput", "Transfer"),
    TransferSubmit: mutation("submitTransfer", "EmptyInput", "Transfer", true),
    TransferApprove: mutation("approveTransfer", "DecisionRequest", "Transfer", true),
    TransferReject: mutation("rejectTransfer", "DecisionRequest", "Transfer", true),
    TransferCancel: mutation("cancelTransfer", "EmptyInput", "Transfer", true),
    TransferDispatch: mutation("dispatchTransfer", "EmptyInput", "Transfer", true),
    ReceiveTransfer: mutation("receiveTransfer", "ReceiptInput", "Transfer", true)
  };
  components.schemas.ForecastExplanation = {
    type: "object", additionalProperties: false,
    required: ["forecast_id", "explanation", "facts"],
    properties: {
      forecast_id: { $ref: "#/components/schemas/UUID" },
      facts: { type: "object", additionalProperties: { type: "integer", format: "int64", minimum: 0 } },
      explanation: {
        type: "object", additionalProperties: false,
        required: ["fact_ids", "caveat_codes", "provider", "model_id", "prompt_version", "input_sha256", "latency_ms", "input_tokens", "output_tokens", "estimated_cost_usd", "generated_at"],
        properties: {
          fact_ids: { type: "array", minItems: 1, items: { type: "string" } },
          caveat_codes: { type: "array", items: { type: "string" } }, provider: { type: "string", enum: ["bedrock"] }, model_id: { type: "string" }, prompt_version: { type: "string" }, input_sha256: { type: "string", pattern: "^[a-f0-9]{64}$" }, latency_ms: { type: "integer", minimum: 0 }, input_tokens: { type: "integer", minimum: 0 }, output_tokens: { type: "integer", minimum: 0 }, estimated_cost_usd: { type: "string" }, generated_at: { $ref: "#/components/schemas/Timestamp" }
        }
      }
    }
  };
  components["x-mutation"].CreateForecastExplanation.responses[502] = { $ref: "#/components/responses/Error" };
  components["x-mutation"].CreateForecastExplanation.responses[503] = { $ref: "#/components/responses/Error" };
  components.schemas.CatalogLifecycleInput = {
    type: "object",
    additionalProperties: false,
    required: ["expected_version"],
    properties: {
      expected_version: { type: "integer", format: "int64", minimum: 1, description: "Required current monotonic lifecycle version; stale values return 409." }
    }
  };
  components.requestBodies.CatalogLifecycleInput = {
    required: true,
    content: { "application/json": { schema: { $ref: "#/components/schemas/CatalogLifecycleInput" }, example: { expected_version: 1 } } }
  };
  for (const [operation, resource, schema] of [["ArchiveProduct", "product", "Product"], ["RestoreProduct", "product", "Product"], ["ArchiveSupplier", "supplier", "Supplier"], ["RestoreSupplier", "supplier", "Supplier"]]) {
    components["x-mutation"][operation] = mutation(operation[0].toLowerCase() + operation.slice(1), "CatalogLifecycleInput", schema, true);
    components["x-mutation"][operation].responses[404] = { $ref: "#/components/responses/Error" };
    components["x-mutation"][operation].description = `Catalog ${operation.startsWith("Archive") ? "archive" : "restore"} for the tenant-owned ${resource}. Locks the row, checks expected_version, increments lifecycle_version exactly once, preserves the UUID and historical references, and records the idempotent audit/outbox mutation.`;
  }
  for (const schemaName of ["Product", "Supplier"]) {
    for (const field of ["archived_at", "lifecycle_version"]) {
      if (!components.schemas[schemaName].required.includes(field)) components.schemas[schemaName].required.push(field);
    }
    components.schemas[schemaName].properties.archived_at = { $ref: "#/components/schemas/Timestamp", nullable: true };
    components.schemas[schemaName].properties.lifecycle_version = { type: "integer", format: "int64", minimum: 1 };
  }
  const statusParameter = { name: "status", in: "query", required: false, schema: { type: "string", enum: ["active", "archived", "all"], default: "active" }, description: "Filters records before search/category predicates and pagination. Omitted defaults to active; archived records remain readable by explicit archived/all selection and detail routes." };
  for (const listName of ["Products", "Suppliers"]) {
    const list = components["x-list"][listName];
    if (!list.parameters.some((parameter) => parameter.name === "status")) list.parameters.push(statusParameter);
  }
  components["x-mutation"].UpsertSupplierProduct.responses[404] = { $ref: "#/components/responses/Error" };
  components["x-list"].Locations = typedList("listLocations", "Location");
  // Products/Suppliers list filters are authoritative in the source document.
  // Preserve their distinct search semantics and category/paging contracts.
  components["x-list"].ApprovalPolicies = pagedList("listApprovalPolicies", "ApprovalPolicy");
  components.schemas.ApprovalStepInput = { type: "object", additionalProperties: false, required: ["approver_role", "allow_self_approval"], properties: { approver_role: { type: "string", enum: ["organization_admin", "purchasing_manager", "branch_manager"] }, allow_self_approval: { type: "boolean" } } };
  components.schemas.ApprovalPolicyInput = { type: "object", additionalProperties: false, required: ["name", "min_amount_minor"], properties: { name: { type: "string", minLength: 1, maxLength: 120 }, min_amount_minor: { type: "integer", format: "int64", minimum: 0, maximum: 9000000000000000 }, approver_role: { type: "string", enum: ["organization_admin", "purchasing_manager", "branch_manager"], description: "Legacy single-step input. Required when steps is omitted." }, allow_self_approval: { type: "boolean", description: "Legacy single-step input; defaults to false when omitted." }, branch_id: { $ref: "#/components/schemas/UUID" }, expires_after_hours: { type: "integer", minimum: 1, maximum: 720, default: 24 }, require_distinct_approvers: { type: "boolean", default: true }, steps: { type: "array", minItems: 1, maxItems: 10, items: { $ref: "#/components/schemas/ApprovalStepInput" } } } };
  components.requestBodies.ApprovalPolicyInput = { required: true, content: { "application/json": { schema: { $ref: "#/components/schemas/ApprovalPolicyInput" }, example: { name: "Two authorities", min_amount_minor: 0, branch_id: "00000000-0000-0000-0000-000000000001", expires_after_hours: 24, require_distinct_approvers: true, steps: [{ approver_role: "purchasing_manager", allow_self_approval: false }, { approver_role: "organization_admin", allow_self_approval: false }] } } } };
  components.schemas.ApprovalPolicyInput.properties.branch_id = { type: "string", format: "uuid", nullable: true, description: "Omit or use null for organization-wide scope; branch-restricted administrators must supply an authorized branch." };
  components.schemas.ApprovalPolicyEditInput = { ...components.schemas.ApprovalPolicyInput, description: "Full replacement of the create fields. Omitted optional fields reset to create defaults. Does not change active state or already-submitted purchase-order snapshots.", required: [...components.schemas.ApprovalPolicyInput.required, "version"], properties: { ...components.schemas.ApprovalPolicyInput.properties, version: { type: "integer", minimum: 1, description: "Required current policy version. Missing, null or invalid values return 422; stale values return 409." } } };
  components.schemas.PolicyVersionInput = { type: "object", additionalProperties: false, required: ["version"], properties: { version: { type: "integer", minimum: 1, description: "Required current policy version. Missing, null or invalid values return 422; stale values return 409." } } };
  components.requestBodies.ApprovalPolicyEditInput = { required: true, content: { "application/json": { schema: { $ref: "#/components/schemas/ApprovalPolicyEditInput" }, example: { name: "Updated approval", min_amount_minor: 0, approver_role: "purchasing_manager", version: 1 } } } };
  components.requestBodies.PolicyVersionInput = { required: true, content: { "application/json": { schema: { $ref: "#/components/schemas/PolicyVersionInput" }, example: { version: 1 } } } };
  for (const operation of ["ReplaceApprovalPolicy", "DeactivateApprovalPolicy", "ReactivateApprovalPolicy"]) {
    components["x-mutation"][operation].description = "Organization administrators only, within authorized policy branch scope. Locks and checks version, increments it on success, and preserves submitted purchase-order snapshots. Mutations are idempotent with the same request key and payload.";
    components["x-mutation"][operation].responses[404] = { $ref: "#/components/responses/Error" };
  }
  components["x-mutation"].DeactivateApprovalPolicy.description += " Removes the policy from future matching; submission returns 409 if no other active policy matches.";
  components["x-mutation"].ReactivateApprovalPolicy.description += " Restores the policy for future matching without deleting history.";
  components.schemas.ApprovalPolicy = { type: "object", additionalProperties: false, required: ["id", "organization_id", "name", "min_amount_minor", "approver_role", "allow_self_approval", "expires_after_hours", "require_distinct_approvers"], properties: { id: { $ref: "#/components/schemas/UUID" }, organization_id: { $ref: "#/components/schemas/UUID" }, name: { type: "string" }, min_amount_minor: { type: "integer", format: "int64" }, approver_role: { type: "string" }, allow_self_approval: { type: "boolean" }, branch_id: { $ref: "#/components/schemas/UUID", nullable: true }, steps: { type: "array", nullable: true, items: { $ref: "#/components/schemas/ApprovalStepInput" } }, expires_after_hours: { type: "integer", minimum: 1, maximum: 720 }, require_distinct_approvers: { type: "boolean" } } };
  components.schemas.ApprovalPolicy.required.push("version", "active");
  components.schemas.ApprovalPolicy.properties.version = { type: "integer", minimum: 1, default: 1 };
  components.schemas.ApprovalPolicy.properties.active = { type: "boolean", default: true, description: "Only active matching policies can be selected for new submissions. Existing submitted snapshots remain unchanged." };
  components.schemas.ApprovalPolicy.description = "Shared purchase-order and transfer approval policy. The policy must match the document organization, authorized branch scope, and minimum known valuation. A non-draft transfer without a matching active policy or known valuation is rejected with 409; a matching transfer snapshots the policy and enters pending_approval without reserving stock.";
  components.schemas.DecisionRequest = { type: "object", additionalProperties: false, required: ["version", "step_index"], properties: { reason: { type: "string", maxLength: 2000 }, version: { type: "integer", minimum: 1, description: "Required optimistic concurrency guard; the current order version must match." }, step_index: { type: "integer", minimum: 0, description: "Required optimistic concurrency guard; the current approval step must match." } } };
  components.requestBodies.DecisionRequest = { required: true, content: { "application/json": { schema: { $ref: "#/components/schemas/DecisionRequest" }, example: { version: 2, step_index: 0 } } } };
  components.schemas.RequestChangesInput = { ...components.schemas.DecisionRequest, required: ["reason", "version", "step_index"] };
  components.requestBodies.RequestChangesInput = { required: true, content: { "application/json": { schema: { $ref: "#/components/schemas/RequestChangesInput" }, example: { reason: "Reduce quantity after reviewing demand.", version: 2, step_index: 0 } } } };
  components.schemas.ApprovalDecision = { type: "object", additionalProperties: false, required: ["id", "organization_id", "purchase_order_id", "transfer_order_id", "document_type", "actor", "decision", "document_version", "step_index", "reason", "created_at", "status", "location_id", "location_name"], properties: { id: { $ref: "#/components/schemas/UUID" }, organization_id: { $ref: "#/components/schemas/UUID" }, purchase_order_id: { $ref: "#/components/schemas/UUID", nullable: true }, transfer_order_id: { $ref: "#/components/schemas/UUID", nullable: true }, document_type: { type: "string", enum: ["purchase", "transfer"] }, actor: { type: "string" }, decision: { type: "string", enum: ["approve", "reject", "request_changes", "recall"] }, document_version: { type: "integer", minimum: 1 }, step_index: { type: "integer", minimum: 0 }, reason: { type: "string", maxLength: 2000 }, created_at: { $ref: "#/components/schemas/Timestamp" }, status: { type: "string" }, location_id: { $ref: "#/components/schemas/UUID" }, location_name: { type: "string" } } };
  components.parameters.TransferOrderID = { name: "transfer_order_id", in: "query", schema: { $ref: "#/components/schemas/UUID" }, description: "Optional transfer approval-history filter." };
  components["x-list"].Approvals = pagedList("listApprovalHistory", "ApprovalDecision", [{ $ref: "#/components/parameters/PurchaseOrderID" }, { $ref: "#/components/parameters/TransferOrderID" }]);
  components["x-list"].PurchaseOrders = pagedList("listPurchaseOrders", "PurchaseOrder", [{ $ref: "#/components/parameters/PurchaseOrderStatus" }]);
  document.paths["/api/v1/purchase-orders/{id}/approve"].post = { $ref: "#/components/x-mutation/ApprovalDecision" };
  document.paths["/api/v1/purchase-orders/{id}/reject"].post = { $ref: "#/components/x-mutation/ApprovalDecision" };
  components["x-mutation"].CreateTransfer.description = "Creates a transfer. `draft: true` creates a draft and never reserves stock. Otherwise the transfer requires a matching active approval policy and known valuation, snapshots that policy, and enters `pending_approval`; a missing policy or valuation returns 409. Stock is reserved atomically only after final approval.";
  components["x-mutation"].TransferSubmit.description = "Submits a draft transfer. It requires a matching active approval policy and known valuation, snapshots the policy, and enters `pending_approval`; otherwise it returns 409. It does not reserve stock.";
  components["x-mutation"].TransferApprove.description = "Records an approval decision using the current version and approval step. Final approval atomically reserves stock and returns `approved`; insufficient stock returns 409.";
  components["x-mutation"].TransferReject.description = "Records a rejection decision using the current version and approval step and returns the rejected transfer. Pending transfers have no stock reservation.";
  components.schemas.PurchaseOrderEditInput = { ...components.schemas.PurchaseOrderInput, required: [...components.schemas.PurchaseOrderInput.required, "version"], properties: { ...components.schemas.PurchaseOrderInput.properties, version: { type: "integer", minimum: 1 } } };
  components.requestBodies.PurchaseOrderEditInput = { required: true, content: { "application/json": { schema: { $ref: "#/components/schemas/PurchaseOrderEditInput" }, example: { supplier_id: "00000000-0000-0000-0000-000000000001", location_id: "00000000-0000-0000-0000-000000000002", expected_date: "2026-10-21", version: 2, items: [{ product_id: "00000000-0000-0000-0000-000000000003", quantity_milli: 1000 }] } } } };
  components.schemas.RecallInput = { type: "object", additionalProperties: false, required: ["version", "reason"], properties: { version: { type: "integer", minimum: 1 }, reason: { type: "string", minLength: 1, maxLength: 2000 } } };
  components.requestBodies.RecallInput = { required: true, content: { "application/json": { schema: { $ref: "#/components/schemas/RecallInput" }, example: { version: 3, reason: "Delivery schedule changed." } } } };
  Object.assign(components.schemas.PurchaseOrder.properties, { approval_steps: { type: "array", nullable: true, items: { $ref: "#/components/schemas/ApprovalStepInput" } }, approval_step_index: { type: "integer", minimum: 0 }, approval_expires_at: { $ref: "#/components/schemas/Timestamp", nullable: true }, require_distinct_approvers: { type: "boolean" }, approval_policy_id: { $ref: "#/components/schemas/UUID", nullable: true } });
  components.schemas.PurchaseOrder.required.push("approval_step_index", "require_distinct_approvers");
  components.schemas.Product.properties.category_id = { $ref: "#/components/schemas/UUID", nullable: true };
  components.schemas.ProductCategoryInput = { type: "object", additionalProperties: false, required: ["name"], properties: { name: { type: "string", minLength: 1, maxLength: 120 } } };
  components.requestBodies.ProductCategoryInput = { required: true, content: { "application/json": { schema: { $ref: "#/components/schemas/ProductCategoryInput" }, example: { name: "Pantry" } } } };
  components.schemas.ProductCategory = { type: "object", additionalProperties: false, required: ["id", "organization_id", "name", "created_at", "updated_at"], properties: { id: { $ref: "#/components/schemas/UUID" }, organization_id: { $ref: "#/components/schemas/UUID" }, name: { type: "string" }, created_at: { $ref: "#/components/schemas/Timestamp" }, updated_at: { $ref: "#/components/schemas/Timestamp" } } };
  components.schemas.ProductMetadataInput = { type: "object", additionalProperties: false, required: ["category_id"], properties: { category_id: { $ref: "#/components/schemas/UUID", nullable: true } } };
  components.requestBodies.ProductMetadataInput = { required: true, content: { "application/json": { schema: { $ref: "#/components/schemas/ProductMetadataInput" }, example: { category_id: "00000000-0000-0000-0000-000000000001" } } } };
  components.schemas.ProductBarcodeInput = { type: "object", additionalProperties: false, required: ["product_id", "barcode"], properties: { product_id: { $ref: "#/components/schemas/UUID" }, barcode: { type: "string", minLength: 1, maxLength: 128, pattern: "^\\S+$" } } };
  components.requestBodies.ProductBarcodeInput = { required: true, content: { "application/json": { schema: { $ref: "#/components/schemas/ProductBarcodeInput" }, example: { product_id: "00000000-0000-0000-0000-000000000001", barcode: "8850000000000" } } } };
  components.schemas.ProductBarcode = { type: "object", additionalProperties: false, required: ["id", "organization_id", "product_id", "barcode", "created_at"], properties: { id: { $ref: "#/components/schemas/UUID" }, organization_id: { $ref: "#/components/schemas/UUID" }, product_id: { $ref: "#/components/schemas/UUID" }, barcode: { type: "string" }, created_at: { $ref: "#/components/schemas/Timestamp" } } };
  components.schemas.ProductUnitInput = { type: "object", additionalProperties: false, required: ["product_id", "name", "conversion_milli"], properties: { product_id: { $ref: "#/components/schemas/UUID" }, name: { type: "string", minLength: 1, maxLength: 30 }, conversion_milli: { $ref: "#/components/schemas/PositiveMilli" } } };
  components.requestBodies.ProductUnitInput = { required: true, content: { "application/json": { schema: { $ref: "#/components/schemas/ProductUnitInput" }, example: { product_id: "00000000-0000-0000-0000-000000000001", name: "Case", conversion_milli: 12000 } } } };
  components.schemas.ProductUnit = { type: "object", additionalProperties: false, required: ["id", "organization_id", "product_id", "name", "conversion_milli", "created_at"], properties: { id: { $ref: "#/components/schemas/UUID" }, organization_id: { $ref: "#/components/schemas/UUID" }, product_id: { $ref: "#/components/schemas/UUID" }, name: { type: "string" }, conversion_milli: { $ref: "#/components/schemas/PositiveMilli" }, created_at: { $ref: "#/components/schemas/Timestamp" } } };
  const filteredList = (operationId, schema) => ({ ...typedList(operationId, schema), parameters: [...typedList(operationId, schema).parameters, { name: "product_id", in: "query", schema: { $ref: "#/components/schemas/UUID" } }] });
  components["x-list"].ProductCategories = typedList("listProductCategories", "ProductCategory");
  components["x-list"].ProductBarcodes = filteredList("listProductBarcodes", "ProductBarcode");
  components["x-list"].ProductUnits = filteredList("listProductUnits", "ProductUnit");
  Object.assign(document.paths, {
    "/api/v1/approval-policies/{id}": { patch: { $ref: "#/components/x-mutation/ReplaceApprovalPolicy" } },
    "/api/v1/approval-policies/{id}/deactivate": { post: { $ref: "#/components/x-mutation/DeactivateApprovalPolicy" } },
    "/api/v1/approval-policies/{id}/reactivate": { post: { $ref: "#/components/x-mutation/ReactivateApprovalPolicy" } },
    "/api/v1/product-categories": { get: { $ref: "#/components/x-list/ProductCategories" }, post: { $ref: "#/components/x-mutation/CreateProductCategory" } },
    "/api/v1/product-categories/{id}": { patch: { $ref: "#/components/x-mutation/RenameProductCategory" } },
    "/api/v1/products/{id}/metadata": { patch: { $ref: "#/components/x-mutation/AssignProductCategory" } },
    "/api/v1/product-barcodes": { get: { $ref: "#/components/x-list/ProductBarcodes" }, post: { $ref: "#/components/x-mutation/CreateProductBarcode" } },
    "/api/v1/product-units": { get: { $ref: "#/components/x-list/ProductUnits" }, post: { $ref: "#/components/x-mutation/CreateProductUnit" } },
    "/api/v1/purchase-orders/{id}": { patch: { $ref: "#/components/x-mutation/EditPurchaseOrder" } },
    "/api/v1/purchase-orders/{id}/recall": { post: { $ref: "#/components/x-mutation/RecallPurchaseOrder" } }
  });
  components["x-list"].Memberships = typedList("listMemberships", "MembershipRecord", false, false);
  components.schemas.TransferPolicyInput = { type: "object", additionalProperties: false, required: ["source_branch_id", "destination_branch_id", "lead_time_days", "cost_minor"], properties: { source_branch_id: { $ref: "#/components/schemas/UUID" }, destination_branch_id: { $ref: "#/components/schemas/UUID" }, lead_time_days: { type: "integer", minimum: 0, maximum: 89 }, cost_minor: { type: "integer", format: "int64", minimum: 0, maximum: 9000000000000000 } } };
  components.requestBodies.TransferPolicyInput = { required: true, content: { "application/json": { schema: { $ref: "#/components/schemas/TransferPolicyInput" }, example: { source_branch_id: "00000000-0000-0000-0000-000000000001", destination_branch_id: "00000000-0000-0000-0000-000000000002", lead_time_days: 1, cost_minor: 200 } } } };
  components.schemas.TransferPolicy = { type: "object", additionalProperties: false, required: ["organization_id", "source_branch_id", "destination_branch_id", "lead_time_days", "cost_minor", "updated_at"], properties: { organization_id: { $ref: "#/components/schemas/UUID" }, source_branch_id: { $ref: "#/components/schemas/UUID" }, destination_branch_id: { $ref: "#/components/schemas/UUID" }, lead_time_days: { type: "integer", minimum: 0, maximum: 89 }, cost_minor: { type: "integer", format: "int64", minimum: 0, maximum: 9000000000000000 }, updated_at: { $ref: "#/components/schemas/Timestamp" }, source_name: { type: "string" }, destination_name: { type: "string" } } };
  components["x-list"].TransferPolicies = typedList("listTransferPolicies", "TransferPolicy", false, false);
  components.schemas.TransferInput = { type: "object", additionalProperties: false, required: ["source_location_id", "destination_location_id", "items"], properties: { source_location_id: { $ref: "#/components/schemas/UUID" }, destination_location_id: { $ref: "#/components/schemas/UUID" }, items: { type: "array", minItems: 1, maxItems: 100, items: { $ref: "#/components/schemas/LineItem" } }, expected_date: { $ref: "#/components/schemas/Date", description: "Optional expected arrival date. The server accepts only UTC today or later." } } };
  components.requestBodies.TransferInput = { required: true, content: { "application/json": { schema: { $ref: "#/components/schemas/TransferInput" }, example: { source_location_id: "00000000-0000-0000-0000-000000000001", destination_location_id: "00000000-0000-0000-0000-000000000002", expected_date: "2026-10-20", items: [{ product_id: "00000000-0000-0000-0000-000000000003", quantity_milli: 1000 }] } } } };
  components.schemas.Transfer.properties.expected_date = { $ref: "#/components/schemas/Date", nullable: true };
  components.schemas.SimulationInput = { type: "object", additionalProperties: false, required: ["branch_id", "product_id", "transfer_milli", "purchase_milli", "arrival_day"], properties: { branch_id: { $ref: "#/components/schemas/UUID" }, product_id: { $ref: "#/components/schemas/UUID" }, transfer_milli: { $ref: "#/components/schemas/Milli" }, purchase_milli: { $ref: "#/components/schemas/Milli" }, arrival_day: { type: "integer", minimum: 0, maximum: 89, description: "Legacy shared arrival day used when a more specific arrival day is absent." }, transfer_arrival_day: { type: "integer", minimum: 0, maximum: 89 }, purchase_arrival_day: { type: "integer", minimum: 0, maximum: 89 }, safety_stock_milli: { $ref: "#/components/schemas/Milli" }, supplier_id: { $ref: "#/components/schemas/UUID" }, source_location_id: { $ref: "#/components/schemas/UUID" } } };
  components.requestBodies.SimulationInput = { required: true, content: { "application/json": { schema: { $ref: "#/components/schemas/SimulationInput" }, example: { branch_id: "00000000-0000-0000-0000-000000000001", product_id: "00000000-0000-0000-0000-000000000002", transfer_milli: 1000, purchase_milli: 2000, arrival_day: 2, transfer_arrival_day: 1, purchase_arrival_day: 2, safety_stock_milli: 1000, supplier_id: "00000000-0000-0000-0000-000000000003", source_location_id: "00000000-0000-0000-0000-000000000004" } } } };
  components.schemas.Simulation.properties.input = { $ref: "#/components/schemas/SimulationInput" };
  components.schemas.Simulation.properties.result = { type: "object", additionalProperties: false, required: ["projection", "baseline_projection", "hypothetical", "constraints_validated", "timing_policy_validated", "timing_feasible", "source_projection", "cost_minor", "limitations"], properties: { projection: { $ref: "#/components/schemas/Projection" }, baseline_projection: { $ref: "#/components/schemas/Projection" }, hypothetical: { type: "boolean", enum: [true] }, constraints_validated: { type: "boolean" }, timing_policy_validated: { type: "boolean" }, timing_feasible: { type: "boolean", nullable: true }, source_projection: { $ref: "#/components/schemas/Projection", nullable: true }, cost_minor: { type: "integer", format: "int64", minimum: 0, maximum: 9000000000000000, nullable: true }, limitations: { type: "array", items: { type: "string" } } } };
  components.schemas.StockCountItem = { type: "object", additionalProperties: false, required: ["organization_id", "stock_count_id", "product_id", "counted_milli", "expected_on_hand_milli", "expected_reserved_milli", "balance_updated_at", "variance_milli"], properties: { organization_id: { $ref: "#/components/schemas/UUID" }, stock_count_id: { $ref: "#/components/schemas/UUID" }, product_id: { $ref: "#/components/schemas/UUID" }, counted_milli: { $ref: "#/components/schemas/Milli" }, expected_on_hand_milli: { $ref: "#/components/schemas/Milli" }, expected_reserved_milli: { $ref: "#/components/schemas/Milli" }, balance_updated_at: { $ref: "#/components/schemas/Timestamp" }, variance_milli: { type: "integer", format: "int64" }, sku: { type: "string" }, product_name: { type: "string" } } };
  components.schemas.StockCount = { type: "object", additionalProperties: false, required: ["id", "organization_id", "location_id", "actor", "reason", "status", "created_at", "items"], properties: { id: { $ref: "#/components/schemas/UUID" }, organization_id: { $ref: "#/components/schemas/UUID" }, location_id: { $ref: "#/components/schemas/UUID" }, actor: { type: "string" }, reason: { type: "string" }, status: { type: "string", enum: ["draft", "applied", "cancelled"] }, source: { type: "string", nullable: true }, snapshot_id: { type: "string", nullable: true }, request_hash: { type: "string", nullable: true }, observed_at: { $ref: "#/components/schemas/Timestamp", nullable: true }, created_at: { $ref: "#/components/schemas/Timestamp" }, applied_at: { $ref: "#/components/schemas/Timestamp", nullable: true }, location_name: { type: "string" }, items: { type: "array", items: { $ref: "#/components/schemas/StockCountItem" } } } };
  components["x-list"].StockCounts = typedList("listStockCounts", "StockCount");
  components.schemas.Movement = { type: "object", additionalProperties: false, required: ["id", "organization_id", "location_id", "product_id", "quantity_milli", "reason", "actor", "created_at"], properties: { id: { $ref: "#/components/schemas/UUID" }, organization_id: { $ref: "#/components/schemas/UUID" }, location_id: { $ref: "#/components/schemas/UUID" }, product_id: { $ref: "#/components/schemas/UUID" }, quantity_milli: { type: "integer", format: "int64" }, reason: { type: "string" }, reference_id: { $ref: "#/components/schemas/UUID", nullable: true }, actor: { type: "string" }, created_at: { $ref: "#/components/schemas/Timestamp" }, sku: { type: "string" }, product_name: { type: "string" }, location_name: { type: "string" } } };
  components.schemas.ImportJob = { type: "object", additionalProperties: false, required: ["id", "organization_id", "source", "row_count", "actor", "created_at"], properties: { id: { $ref: "#/components/schemas/UUID" }, organization_id: { $ref: "#/components/schemas/UUID" }, source: { type: "string" }, row_count: { type: "integer", minimum: 0 }, actor: { type: "string" }, created_at: { $ref: "#/components/schemas/Timestamp" } } };
  components.schemas.AuditEvent = { type: "object", additionalProperties: false, required: ["id", "organization_id", "actor", "action", "resource_id", "created_at"], properties: { id: { $ref: "#/components/schemas/UUID" }, organization_id: { $ref: "#/components/schemas/UUID" }, actor: { type: "string" }, action: { type: "string" }, resource_id: { type: "string" }, created_at: { $ref: "#/components/schemas/Timestamp" } } };
  components["x-list"].Movements = typedList("listInventoryMovements", "Movement");
  components["x-list"].Imports = typedList("listImports", "ImportJob", false, false);
  components["x-list"].Audit = typedList("listAuditEvents", "AuditEvent");
  components.schemas.Plan = { type: "object", additionalProperties: false, required: ["name", "transfer_milli", "purchase_milli", "cost_minor", "lead_time_days", "reason"], properties: { name: { type: "string" }, transfer_milli: { $ref: "#/components/schemas/Milli" }, purchase_milli: { $ref: "#/components/schemas/Milli" }, cost_minor: { type: "integer", format: "int64", minimum: 0 }, lead_time_days: { type: "integer", minimum: 0 }, reason: { type: "string" } } };
  components.schemas.Projection = { type: "object", additionalProperties: false, required: ["daily_milli", "first_stockout_day", "shortage_milli", "ending_milli", "safety_stock_milli"], properties: { daily_milli: { type: "array", items: { type: "integer", format: "int64" } }, first_stockout_day: { type: "integer", minimum: -1 }, shortage_milli: { $ref: "#/components/schemas/Milli" }, ending_milli: { type: "integer", format: "int64" }, safety_stock_milli: { $ref: "#/components/schemas/Milli" } } };
  components.schemas.CandidatePlan = { type: "object", additionalProperties: false, required: ["name", "transfer_milli", "purchase_milli", "cost_minor", "lead_time_days", "reason", "transfer_lead_time_days", "projection", "timing_feasible", "rank"], properties: { name: { type: "string" }, transfer_milli: { $ref: "#/components/schemas/Milli" }, purchase_milli: { $ref: "#/components/schemas/Milli" }, cost_minor: { type: "integer", format: "int64", minimum: 0 }, lead_time_days: { type: "integer", minimum: 0 }, reason: { type: "string" }, supplier_id: { $ref: "#/components/schemas/UUID" }, supplier_name: { type: "string" }, source_location_id: { $ref: "#/components/schemas/UUID" }, source_branch_id: { $ref: "#/components/schemas/UUID" }, source_name: { type: "string" }, transfer_lead_time_days: { type: "integer", minimum: 0, maximum: 89 }, projection: { $ref: "#/components/schemas/Projection" }, source_projection: { $ref: "#/components/schemas/Projection" }, timing_feasible: { type: "boolean" }, rank: { type: "integer", minimum: 1 } } };
  components.schemas.Recommendation = { type: "object", additionalProperties: false, required: ["product_id", "branch_id", "forecast_id", "supplier_name", "plans", "limitations"], properties: { product_id: { $ref: "#/components/schemas/UUID" }, branch_id: { $ref: "#/components/schemas/UUID" }, forecast_id: { $ref: "#/components/schemas/UUID" }, supplier_name: { type: "string", enum: ["Compared replenishment plans"] }, plans: { type: "array", items: { $ref: "#/components/schemas/CandidatePlan" } }, limitations: { type: "array", items: { type: "string" } } } };
  components["x-get"].Recommendations = {
    operationId: "listRecommendations",
    parameters: [{ $ref: "#/components/parameters/Organization" }, { name: "branch_id", in: "query", schema: { $ref: "#/components/schemas/UUID" } }, { name: "product_id", in: "query", schema: { $ref: "#/components/schemas/UUID" } }],
    responses: {
      200: { description: "Recommendation list.", content: { "application/json": { schema: {
        type: "object", additionalProperties: false, required: ["items"],
        properties: { items: { type: "array", items: { $ref: "#/components/schemas/Recommendation" } } }
      } } } },
      401: { $ref: "#/components/responses/Error" },
      403: { $ref: "#/components/responses/Error" },
      422: { $ref: "#/components/responses/Error" }
    }
  };
  // Organization creation has creator-scoped idempotency and no tenant header.
  document.paths["/api/v1/organizations"].post.responses[200] = { $ref: "#/components/responses/Organization" };
  document.paths["/api/v1/organizations"].post.requestBody = { $ref: "#/components/requestBodies/OrganizationInput" };
  void requestBodies;
}

async function verifyRouteCoverage() {
  const directory = resolve(root, "services/api/internal/application");
  const files = (await readdir(directory)).filter((file) => file.endsWith(".go") && !file.endsWith("_test.go"));
  const sources = await Promise.all(files.map((file) => readFile(resolve(directory, file), "utf8")));
  const operations = new Set();
  for (const sourceText of sources) {
    for (const match of sourceText.matchAll(/api\.route\(\s*router\s*,\s*"(GET|POST|PATCH)"\s*,\s*"([^"]+)"(?!\s*\+)/g)) operations.add(`${match[1].toLowerCase()} /api/v1${match[2]}`);
    for (const match of sourceText.matchAll(/router\.(Get|Post)\("(\/api\/v1\/[^"]+)"/g)) operations.add(`${match[1].toLowerCase()} ${match[2]}`);
    for (const match of sourceText.matchAll(/for _, action := range \[\]string\{([^}]+)\}[\s\S]{0,500}?api\.route\(router, "POST", "([^"]+)"\+action/g)) {
      for (const action of match[1].matchAll(/"([^"]+)"/g)) operations.add(`post /api/v1${match[2]}${action[1]}`);
    }
  }
  const missing = [...operations].filter((operation) => { const [method, path] = operation.split(" "); return !spec.paths[path]?.[method]; });
  if (missing.length) throw new Error(`OpenAPI is missing wired route path(s): ${missing.join(", ")}`);
  const serialized = JSON.stringify(spec);
  if (serialized.includes("additionalProperties\":true") || serialized.includes("#/components/schemas/Resource")) {
    throw new Error("OpenAPI contains a generic resource schema or permissive object schema.");
  }
  for (const reference of serialized.match(/#\/components\/[A-Za-z-]+\/[A-Za-z0-9_-]+/g) ?? []) {
    const [, , group, name] = reference.split("/");
    if (!spec.components[group]?.[name]) throw new Error(`OpenAPI contains unresolved component reference: ${reference}`);
  }
}

if (check) {
  await verifyRouteCoverage();
  const currentJson = await readFile(jsonTarget, "utf8");
  const currentYaml = await readFile(yamlTarget, "utf8");
  if (currentJson !== json || JSON.stringify(load(currentYaml)) !== JSON.stringify(spec)) {
    throw new Error("Generated OpenAPI artifacts are stale; run npm run contracts.");
  }
  process.stdout.write("OpenAPI generated artifacts are current.\n");
} else {
  await mkdir(resolve(root, "docs"), { recursive: true });
  await Promise.all([writeFile(jsonTarget, json), writeFile(yamlTarget, yaml)]);
  process.stdout.write("Generated docs/swagger.json and docs/swagger.yaml.\n");
}
