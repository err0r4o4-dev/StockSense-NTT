import { Select } from "../../ui/select";
import { formatNumber } from "../../i18n/core";
import { useI18n } from "../../i18n/provider";
import { Text } from "../../i18n/text";
import { useIsMutating, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { z } from "zod";
import { Field, fieldClass, useOrganization } from "../../app";
import { apiRequest } from "../../lib/api";
import "./product-metadata.css";
import { ProductMaintenance, type MaintainedProduct } from "./product-maintenance";
import { ProductCategoryAssignment } from "./product-category-assignment";
import { ProductMetadataCreation } from "./product-metadata-creation";
import { CategoryManagementForms, useCategoryManagement } from "./product-category-management";
import { useCategoryMetadataRead } from "./category-metadata-read";
import { useProductMetadataRead } from "./product-metadata-read";
import { useMetadataProducts, useMetadataSelectedProduct, type MetadataProduct, type ProductReadContext } from "./product-metadata-selection";
import { MetadataPager as Pager } from "./metadata-pager";
import { currentCatalogDetailReady, productDetailSchema } from "./catalog-detail-contract";
import { SectionHeader } from "../../ui/operational-primitives";
type Product = MetadataProduct;
type Category = {
    id: string;
    name: string;
};
type Organization = {
    id: string;
    role?: string;
};
const pageSize = 20;
const requestSize = 21;
const savedIdentity = z.object({ id: z.string().min(1) });
const organizationListItem = savedIdentity.extend({ role: z.string().optional() }).passthrough();
async function listWithSignal<T>(endpoint: string, organizationId: string, signal: AbortSignal, item: z.ZodType<T>, maximum = requestSize) {
    const result = z.object({ items: z.array(item).max(maximum) }).safeParse(await apiRequest<unknown>(endpoint, { organizationId, signal }));
    if (!result.success) throw new Error("Invalid catalog metadata collection.");
    return result.data;
}
function ErrorState({ name, retry }: {
    name: string;
    retry: () => void;
}) { const { t: tr } = useI18n(); return <div className="metadata-error" role="alert"><Text value="Unable to load" />{" "}{tr(name)}. <button type="button" className="secondary-button" onClick={retry}><Text value="Retry" />{" "}{tr(name)}</button></div>; }
function ProductDetails({ organizationId, product, categories, categoryRead, readContext, canWrite, onProductSaved }: {
    organizationId: string;
    product: Product;
    categories: Category[];
    categoryRead: ReturnType<typeof useCategoryMetadataRead>;
    readContext: ProductReadContext;
    canWrite: boolean;
    onProductSaved: (product: MaintainedProduct) => void;
}) {
  const { locale } = useI18n();
    const client = useQueryClient();
    // The list can retain an older active row. New writes use current detail;
    // historical reads and reconciliation keep their existing readiness gates.
    const startReady = () => currentCatalogDetailReady(client.getQueryState(["product", organizationId, product.id]), productDetailSchema, organizationId, product.id, { activeOnly: true });
    const [barcodeOffset, setBarcodeOffset] = useState(0);
    const [unitOffset, setUnitOffset] = useState(0);
    const barcodes = useProductMetadataRead("barcode", organizationId, product.id, barcodeOffset);
    const units = useProductMetadataRead("unit", organizationId, product.id, unitOffset);
    const assigning = useIsMutating({ mutationKey: ["catalog-edit", organizationId, "product-metadata", product.id], exact: true }) > 0;
    const creating = useIsMutating({ mutationKey: ["catalog-metadata-create", organizationId, product.id] }) > 0;
    return <div className="metadata-layout metadata-details">
    <ProductMaintenance organizationId={organizationId} productID={product.id} canWrite={canWrite} onSaved={onProductSaved} readContext={readContext} />
    <ProductCategoryAssignment organizationId={organizationId} product={product} categories={categories} canWrite={canWrite} busy={creating} readable={readContext.readable && categoryRead.visible} choicesReady={() => readContext.ready() && categoryRead.ready()} startReady={startReady} />
    <section><SectionHeader level={3} title={<Text value="Barcode identifiers" />} />{readContext.readable && (barcodes.busy ? <p role="status"><Text value="Loading barcodes…" /></p> : !barcodes.visible ? <ErrorState name="barcodes" retry={() => void barcodes.retry()}/> : <>{!barcodes.data!.items.length && <p className="field-help"><Text value="No barcodes for this product." /></p>}<ul className="metadata-list">{barcodes.data!.items.slice(0, pageSize).map((item) => <li key={item.id}>{"barcode" in item ? item.barcode : ""}</li>)}</ul><Pager name="barcodes" offset={barcodeOffset} more={barcodes.data!.items.length === requestSize} setOffset={setBarcodeOffset}/></>)}<ProductMetadataCreation kind="barcode" organizationId={organizationId} productID={product.id} canWrite={canWrite} busy={assigning} readable={readContext.readable && barcodes.visible} readReady={() => readContext.ready() && barcodes.ready()} startReady={startReady} /></section>
    <section><SectionHeader level={3} title={<Text value="Descriptive units" />} />{readContext.readable && (units.busy ? <p role="status"><Text value="Loading units…" /></p> : !units.visible ? <ErrorState name="units" retry={() => void units.retry()}/> : <>{!units.data!.items.length && <p className="field-help"><Text value="No descriptive units for this product." /></p>}<ul className="metadata-list">{units.data!.items.slice(0, pageSize).map((item) => <li key={item.id}>{"name" in item ? <>{item.name}: {formatNumber(item.conversion_milli, locale)} {" "}<Text value="thousandths" /></> : ""}</li>)}</ul><Pager name="units" offset={unitOffset} more={units.data!.items.length === requestSize} setOffset={setUnitOffset}/></>)}<ProductMetadataCreation kind="unit" organizationId={organizationId} productID={product.id} canWrite={canWrite} busy={assigning} readable={readContext.readable && units.visible} readReady={() => readContext.ready() && units.ready()} startReady={startReady} /></section>
  </div>;
}
export function ProductMetadata({ manageCategories = true }: { manageCategories?: boolean } = {}) { const { organizationId } = useOrganization(); return <Workspace key={organizationId} organizationId={organizationId} manageCategories={manageCategories}/>; }

/** Directory selection uses the same validated detail reader without a second picker. */
export function SelectedProductMetadata({ productID }: { productID: string }) {
  const { organizationId } = useOrganization();
  const [notice, setNotice] = useState("");
  const categories = useCategoryMetadataRead(organizationId, 0);
  const selected = useMetadataSelectedProduct(organizationId, productID);
  const organizations = useQuery({ queryKey: ["organizations"], queryFn: ({ signal }) => listWithSignal<Organization>("/organizations", "", signal, organizationListItem, 500) });
  const canWrite = organizations.isSuccess && ["organization_admin", "purchasing_manager"].includes(organizations.data.items.find((item) => item.id === organizationId)?.role ?? "");
  const readContext: ProductReadContext = { readable: selected.visible, ready: selected.ready, retry: selected.retry };
  // Keep a validated identity mounted during refresh; nested fields and writes
  // remain concealed/locked until the current detail read is ready again.
  return <section className="product-metadata panel">
    <SectionHeader title={<Text value="Product details" />} />
    {selected.busy ? <p role="status"><Text value="Loading selected product…" /></p> : !selected.visible && <ErrorState name="selected product" retry={() => void selected.retry()} />}
    {selected.visible && notice && <p role="status" className="success"><Text value="Product details saved." /></p>}
    {selected.data && <ProductDetails organizationId={organizationId} product={selected.data} categories={categories.visible ? categories.data!.items.slice(0, pageSize) : []} categoryRead={categories} readContext={readContext} canWrite={canWrite} onProductSaved={() => setNotice("Product details saved.")} />}
  </section>;
}
function Workspace({ organizationId, manageCategories }: {
    manageCategories: boolean;
    organizationId: string;
}) {
  const { t: tr } = useI18n();
    const [search, setSearch] = useState("");
    const [productOffset, setProductOffset] = useState(0);
    const [categoryOffset, setCategoryOffset] = useState(0);
    const [selectedSnapshot, setSelectedSnapshot] = useState<Product | null>(null);
    const selected = selectedSnapshot?.id ?? "";
    const [productNotice, setProductNotice] = useState("");
    const organizations = useQuery({ queryKey: ["organizations"], queryFn: ({ signal }) => listWithSignal<Organization>("/organizations", "", signal, organizationListItem, 500) });
    const canWrite = organizations.isSuccess && ["organization_admin", "purchasing_manager"].includes(organizations.data?.items.find((item) => item.id === organizationId)?.role ?? "");
    const categories = useCategoryMetadataRead(organizationId, categoryOffset);
    const categoryManagement = useCategoryManagement(organizationId, canWrite, categories.ready);
    const products = useMetadataProducts(organizationId, search, productOffset);
    const selectedProduct = useMetadataSelectedProduct(organizationId, selected);
    const readContext: ProductReadContext = { readable: products.visible && selectedProduct.visible, ready: () => products.ready() && selectedProduct.ready(), retry: selectedProduct.retry };
    const productItems = products.visible ? products.data!.items.slice(0, pageSize) : [];
    const categoryItems = categories.visible ? categories.data!.items.slice(0, pageSize) : [];
    // Keep only a previously validated identity mounted while reads recover.
    // All nested summaries/fields and writes still require the current context.
    const product = productItems.find((item) => item.id === selected) ?? (selectedProduct.visible ? selectedProduct.data : undefined) ?? selectedSnapshot;
    return <section className="product-metadata panel" aria-labelledby="product-metadata-title"><SectionHeader headingId="product-metadata-title" title={<Text value="Product metadata" />} description={<Text value="Categories, barcode identifiers, and descriptive units are managed per organization. Units do not convert stock or prices." />} />{productNotice && readContext.readable && <p className="success" role="status">{tr(productNotice)}</p>}<div className="metadata-layout"><section><SectionHeader level={3} title={<Text value="Products" />} /><Field label={tr("Search products")}><input className={fieldClass} value={search} onChange={(event) => { setSearch(event.target.value); setProductOffset(0); }}/></Field>{products.busy ? <p role="status"><Text value="Loading products…" /></p> : !products.visible ? <ErrorState name="products" retry={() => void products.retry()}/> : <><Field label={tr("Product")}><Select className={fieldClass} value={selected} onChange={(event) => { const value = event.target.value; if (!value) { setSelectedSnapshot(null); setProductNotice(""); return; } const chosen = products.choice(value); if (chosen) { setSelectedSnapshot(chosen); setProductNotice(""); } }}><option value=""><Text value="Select a product" /></option>{selected && !productItems.some((item) => item.id === selected) && <option value={selected}>{selectedProduct.visible ? <>{selectedProduct.data!.name} ({selectedProduct.data!.sku}<Text value=") · selected outside these results" /></> : <Text value="Selected product unavailable" />}</option>}{productItems.map((item) => <option key={item.id} value={item.id}>{item.sku ? tr("{p0} ({p1})", { p0: item.name, p1: item.sku }) : item.name}</option>)}</Select></Field>{!productItems.length && <p className="field-help"><Text value="No products match this server search." /></p>}<Pager name="products" offset={productOffset} more={products.data?.items.length === requestSize} setOffset={setProductOffset}/></>}</section>{manageCategories && <section><SectionHeader level={3} title={<Text value="Categories" />} />{categories.busy ? <p role="status"><Text value="Loading categories…" /></p> : !categories.visible ? <ErrorState name="categories" retry={() => void categories.retry()} /> : <><ul className="metadata-list">{categoryItems.map((item) => <li key={item.id}>{item.name}{canWrite && <button type="button" className="secondary-button" disabled={categoryManagement.locked} onClick={() => categoryManagement.select(item)}><Text value="Rename category" /></button>}</li>)}</ul>{!categoryItems.length && <p className="field-help"><Text value="No categories on this page." /></p>}<Pager name="categories" offset={categoryOffset} more={categories.data?.items.length === requestSize} setOffset={setCategoryOffset}/></>}<CategoryManagementForms management={categoryManagement} readable={categories.visible} /></section>}</div>{selected && (selectedProduct.busy ? <p role="status"><Text value="Loading selected product…" /></p> : !selectedProduct.visible && <ErrorState name="selected product" retry={() => void selectedProduct.retry()} />)}{product && <ProductDetails key={product.id} organizationId={organizationId} product={product} categories={categoryItems} categoryRead={categories} readContext={readContext} canWrite={canWrite} onProductSaved={(updated) => { setProductNotice(`Product ${updated.sku} details saved.`); }}/>}</section>;
}
