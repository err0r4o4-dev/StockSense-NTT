import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Page, useOrganization } from "../../app";
import { Text } from "../../i18n/text";
import { list } from "../../lib/api";
import { CatalogCreation } from "./catalog-create";
import { CatalogDirectory } from "./catalog-directory";
import { ProductMetadata } from "./product-metadata";
import { SupplierCatalog } from "./supplier-catalog";
import { CategoryManagementForms, useCategoryManagement } from "./product-category-management";
import { useCategoryMetadataRead } from "./category-metadata-read";
import { MetadataPager } from "./metadata-pager";
import { TaskCreationPage } from "../../task-creation-page";

function Categories() {
  const { organizationId } = useOrganization();
  const [offset, setOffset] = useState(0);
  const organizations = useQuery({ queryKey: ["organizations"], queryFn: () => list<{ id: string; role?: string }>("/organizations", "") });
  const canWrite = organizations.isSuccess && ["organization_admin", "purchasing_manager"].includes(organizations.data.items.find((item) => item.id === organizationId)?.role ?? "");
  const categories = useCategoryMetadataRead(organizationId, offset);
  const management = useCategoryManagement(organizationId, canWrite, categories.ready);
  if (!organizationId) return <p role="status"><Text value="Select an organization to manage categories." /></p>;
  return <section className="panel">
    <h2><Text value="Categories" /></h2>
    {categories.busy ? <p role="status"><Text value="Loading categories…" /></p> : !categories.visible ? <div role="alert"><Text value="Unable to load categories." /><button onClick={() => void categories.retry()}><Text value="Retry" /></button></div> : <>
      <ul className="metadata-list">{categories.data!.items.slice(0, 20).map((category) => <li key={category.id}>{category.name}{canWrite && <button className="secondary-button" disabled={management.locked} onClick={() => management.select(category)}><Text value="Rename category" /></button>}</li>)}</ul>
      {!categories.data!.items.length && <p><Text value="No categories on this page." /></p>}
      <MetadataPager name="categories" offset={offset} more={categories.data!.items.length === 21} setOffset={setOffset} />
    </>}
    <CategoryManagementForms management={management} readable={categories.visible} />
  </section>;
}

export function CatalogTasks({ view }: { view: string }) {
  if (view === "categories") return <Page title="Product categories"><Categories /></Page>;
  if (view === "supplier-terms") return <Page title="Supplier catalog terms"><SupplierCatalog /></Page>;
  const product = view === "products";
  return <TaskCreationPage title={product ? "Products" : "Suppliers"} actionLabel={product ? "Add product" : "Add supplier"} creation={<CatalogCreation noun={product ? "product" : "supplier"} />}>
    <CatalogDirectory resource={product ? "products" : "suppliers"} />
    {product ? <ProductMetadata manageCategories={false} /> : <SupplierCatalog detailsOnly />}
  </TaskCreationPage>;
}
