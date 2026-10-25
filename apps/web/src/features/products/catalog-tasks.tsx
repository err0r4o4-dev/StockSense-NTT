import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Page, useOrganization } from "../../app";
import { Text } from "../../i18n/text";
import { useI18n } from "../../i18n/provider";
import { list } from "../../lib/api";
import { CatalogCreation } from "./catalog-create";
import { CatalogDirectory } from "./catalog-directory";
import { SelectedProductMetadata } from "./product-metadata";
import { SupplierCatalog } from "./supplier-catalog";
import { CategoryManagementForms, useCategoryManagement } from "./product-category-management";
import { useCategoryMetadataRead } from "./category-metadata-read";
import { MetadataPager } from "./metadata-pager";
import { TaskCreationPage } from "../../task-creation-page";
import { SectionHeader } from "../../ui/operational-primitives";

function Categories() {
  const { organizationId } = useOrganization();
  const [offset, setOffset] = useState(0);
  const organizations = useQuery({ queryKey: ["organizations"], queryFn: () => list<{ id: string; role?: string }>("/organizations", "") });
  const canWrite = organizations.isSuccess && ["organization_admin", "purchasing_manager"].includes(organizations.data.items.find((item) => item.id === organizationId)?.role ?? "");
  const categories = useCategoryMetadataRead(organizationId, offset);
  const management = useCategoryManagement(organizationId, canWrite, categories.ready);
  if (!organizationId) return <p role="status"><Text value="Select an organization to manage categories." /></p>;
  return <section className="panel">
    <SectionHeader title={<Text value="Categories" />} description={<Text value="Organize products into reusable groups for filtering and planning." />} />
    {categories.busy ? <p role="status"><Text value="Loading categories…" /></p> : !categories.visible ? <div role="alert"><Text value="Unable to load categories." /><button onClick={() => void categories.retry()}><Text value="Retry" /></button></div> : <>
      <ul className="metadata-list">{categories.data!.items.slice(0, 20).map((category) => <li key={category.id}>{category.name}{canWrite && <button className="secondary-button" disabled={management.locked} onClick={() => management.select(category)}><Text value="Rename category" /></button>}</li>)}</ul>
      {!categories.data!.items.length && <p><Text value="No categories on this page." /></p>}
      <MetadataPager name="categories" offset={offset} more={categories.data!.items.length === 21} setOffset={setOffset} />
    </>}
    <CategoryManagementForms placement="page" management={management} readable={categories.visible} />
  </section>;
}

export function CatalogTasks({ view }: { view: string }) {
  const { t: tr } = useI18n();
  const [selectedID, select] = useState("");
  const detail = useRef<HTMLElement>(null);
  useEffect(() => { if (selectedID) detail.current?.focus(); }, [selectedID]);
  if (view === "categories") return <Page title="Product categories" description="Create and maintain reusable product groups for catalog filtering and planning."><Categories /></Page>;
  if (view === "supplier-terms") return <Page title="Supplier catalog terms" description="Review supplier prices and ordering constraints for saved supplier-product pairs."><SupplierCatalog /></Page>;
  const product = view === "products";
  return <TaskCreationPage title={product ? "Products" : "Suppliers"} description={product ? "Browse, search, and manage products used for inventory and planning." : "Browse, search, and manage suppliers used for purchasing."} actionLabel={product ? "Add product" : "Add supplier"} creation={<CatalogCreation noun={product ? "product" : "supplier"} />}>
    <CatalogDirectory resource={product ? "products" : "suppliers"} onSelect={select} selectedID={selectedID} />
    {selectedID && <section ref={detail} tabIndex={-1} className="selected-record" aria-label={tr(product ? "Product details" : "Supplier details")}>
      {product ? <SelectedProductMetadata key={selectedID} productID={selectedID} /> : <SupplierCatalog detailsOnly selectedSupplierID={selectedID} />}
    </section>}
  </TaskCreationPage>;
}
