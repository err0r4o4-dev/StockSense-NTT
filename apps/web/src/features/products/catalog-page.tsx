import { Page, useOrganization } from "../../app";
import { useI18n } from "../../i18n/provider";
import { CatalogTasks } from "./catalog-tasks";
import { CatalogCreation } from "./catalog-create";
import { CatalogDirectory } from "./catalog-directory";
import { ProductMetadata } from "./product-metadata";
import { SupplierCatalog } from "./supplier-catalog";

function OrganizationCatalog() {
  const { t: tr } = useI18n();
  return <Page title={tr("Catalog")} description={tr("Define products and suppliers before stocking or purchasing.")}>
    <CatalogCreation />
    <ProductMetadata />
    <SupplierCatalog />
    <CatalogDirectory resource="products" />
    <CatalogDirectory resource="suppliers" />
  </Page>;
}

export function Catalog({ view }: { view?: string } = {}) {
  const { organizationId } = useOrganization();
  return view ? <CatalogTasks key={`${organizationId}:${view}`} view={view} /> : <OrganizationCatalog key={organizationId} />;
}
