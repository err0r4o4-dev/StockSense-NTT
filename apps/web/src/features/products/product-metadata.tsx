import { formatNumber } from "../../i18n/core";
import { ErrorText } from "../../i18n/error-text";
import { useI18n } from "../../i18n/provider";
import { Text } from "../../i18n/text";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { Field, fieldClass, useOrganization } from "../../app";
import { apiRequest } from "../../lib/api";
import "./product-metadata.css";
import { ProductMaintenance, type MaintainedProduct } from "./product-maintenance";
type Product = {
    id: string;
    sku?: string;
    name?: string;
    category_id?: string | null;
};
type Category = {
    id: string;
    name: string;
};
type Barcode = {
    id: string;
    barcode: string;
};
type ProductUnit = {
    id: string;
    name: string;
    conversion_milli: number;
};
type Organization = {
    id: string;
    role?: string;
};
const pageSize = 20;
const requestSize = 21;
const barcodeSchema = z.object({ barcode: z.string().min(1, "Enter a barcode.").max(128).refine((value) => !/\s/.test(value), "Barcodes cannot contain whitespace.") });
const conversionMessage = "Enter an integer from 1 to 1000000000000.";
const unitSchema = z.object({ name: z.string().trim().min(1, "Enter a unit name.").max(30), conversion: z.string().max(32, conversionMessage).regex(/^\d+$/, conversionMessage).transform(Number).refine((value) => Number.isSafeInteger(value) && value >= 1 && value <= 1000000000000, conversionMessage) });
const categorySchema = z.object({ name: z.string().trim().min(1, "Enter a category name.").max(120) });
function path(base: string, values: Record<string, string | number>) { const params = new URLSearchParams(); Object.entries(values).forEach(([key, value]) => params.set(key, String(value))); return `${base}?${params}`; }
function listWithSignal<T>(endpoint: string, organizationId: string, signal: AbortSignal) { return apiRequest<{
    items: T[];
}>(endpoint, { organizationId, signal }); }
function ErrorState({ name, retry }: {
    name: string;
    retry: () => void;
}) { const { t: tr } = useI18n(); return <div className="metadata-error" role="alert"><Text value="Unable to load" />{" "}{tr(name)}. <button type="button" className="secondary-button" onClick={retry}><Text value="Retry" />{" "}{tr(name)}</button></div>; }
function Pager({ name, offset, more, setOffset }: {
    name: string;
    offset: number;
    more: boolean;
    setOffset: (value: number) => void;
}) { const { t: tr } = useI18n(); return <div className="metadata-pagination"><button type="button" className="secondary-button" disabled={!offset} onClick={() => setOffset(Math.max(0, offset - pageSize))}><Text value="Previous" />{" "}{tr(name)}</button>{more && <button type="button" className="secondary-button" onClick={() => setOffset(offset + pageSize)}><Text value="More" />{" "}{tr(name)}</button>}</div>; }
function ProductDetails({ organizationId, product, categories, canWrite, onProductSaved }: {
    organizationId: string;
    product: Product;
    categories: Category[];
    canWrite: boolean;
    onProductSaved: (product: MaintainedProduct) => void;
}) {
  const { t: tr, locale } = useI18n();
    const client = useQueryClient();
    const [barcodeOffset, setBarcodeOffset] = useState(0);
    const [unitOffset, setUnitOffset] = useState(0);
    const assignment = useForm<{
        category: string;
    }>({ defaultValues: { category: product.category_id ?? "" } });
    const barcode = useForm<z.infer<typeof barcodeSchema>>({ resolver: zodResolver(barcodeSchema), defaultValues: { barcode: "" } });
    const unit = useForm<z.input<typeof unitSchema>, unknown, z.output<typeof unitSchema>>({ resolver: zodResolver(unitSchema), defaultValues: { name: "", conversion: "" } });
    const [reviewedCategory, setReviewedCategory] = useState(product.category_id ?? "");
    const categoryChanged = reviewedCategory !== (product.category_id ?? "");
    const barcodes = useQuery({ queryKey: ["product-metadata-barcodes", organizationId, product.id, barcodeOffset], queryFn: ({ signal }) => listWithSignal<Barcode>(path("/product-barcodes", { product_id: product.id, limit: requestSize, offset: barcodeOffset }), organizationId, signal) });
    const units = useQuery({ queryKey: ["product-metadata-units", organizationId, product.id, unitOffset], queryFn: ({ signal }) => listWithSignal<ProductUnit>(path("/product-units", { product_id: product.id, limit: requestSize, offset: unitOffset }), organizationId, signal) });
    const refresh = (key?: string) => {
        if (key) void client.invalidateQueries({ queryKey: [key, organizationId, product.id] });
        void client.invalidateQueries({ queryKey: ["products", organizationId] });
        void client.invalidateQueries({ queryKey: ["product", organizationId, product.id] });
    };
    const setCategory = useMutation({ mutationFn: ({ category }: {
            category: string;
        }) => apiRequest<Product>(`/products/${product.id}/metadata`, { method: "PATCH", organizationId, body: { category_id: category || null } }), retry: false, onSuccess: (saved) => { assignment.reset({ category: saved.category_id ?? "" }); setReviewedCategory(saved.category_id ?? ""); refresh(); } });
    const addBarcode = useMutation({ mutationFn: ({ barcode: value }: z.infer<typeof barcodeSchema>) => apiRequest("/product-barcodes", { method: "POST", organizationId, body: { product_id: product.id, barcode: value } }), retry: false, onSuccess: () => { barcode.reset(); refresh("product-metadata-barcodes"); } });
    const addUnit = useMutation({ mutationFn: ({ name, conversion }: z.infer<typeof unitSchema>) => apiRequest("/product-units", { method: "POST", organizationId, body: { product_id: product.id, name, conversion_milli: conversion } }), retry: false, onSuccess: () => { unit.reset(); refresh("product-metadata-units"); } });
    const detailBusy = setCategory.isPending || addBarcode.isPending || addUnit.isPending;
    const mutationError = [setCategory, addBarcode, addUnit].find((item) => item.isError)?.error as Error | undefined;
    return <div className="metadata-layout metadata-details">{[setCategory, addBarcode, addUnit].some((item) => item.isSuccess) && <p className="success" role="status"><Text value="Saved. The server returned the persisted metadata." /></p>}{mutationError && <p className="form-error" role="alert">{<ErrorText error={mutationError} />} {" "}<Text value="Resolve any conflict or server error, then try again." /></p>}
    <ProductMaintenance organizationId={organizationId} productID={product.id} canWrite={canWrite} onSaved={onProductSaved} />
    <section>
      <h3><Text value="Category assignment" /></h3>
      {categoryChanged && <div className="metadata-error" role="alert">
        <p><Text value="The saved category changed. Review its latest value before saving; reloading discards this category draft." /></p>
        <button type="button" className="secondary-button" disabled={detailBusy} onClick={() => {
          assignment.reset({ category: product.category_id ?? "" });
          setReviewedCategory(product.category_id ?? "");
          setCategory.reset();
        }}><Text value="Discard draft and reload category" /></button>
      </div>}
      <form className="metadata-inline-form" onSubmit={assignment.handleSubmit((values) => canWrite && !categoryChanged && setCategory.mutate(values))}>
        <Field label={tr("Category")}>
          <select className={fieldClass} disabled={!canWrite || detailBusy || categoryChanged} {...assignment.register("category")}>
            <option value=""><Text value="No category" /></option>
            {product.category_id && !categories.some((item) => item.id === product.category_id) && <option value={product.category_id}><Text value="Saved category (not on this page)" /></option>}
            {categories.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select>
        </Field>
        <button className="button" disabled={!canWrite || detailBusy || categoryChanged}><Text value="Save category" /></button>
      </form>
    </section>
    <section><h3><Text value="Barcode identifiers" /></h3>{barcodes.isPending ? <p role="status"><Text value="Loading barcodes…" /></p> : barcodes.isError ? <ErrorState name="barcodes" retry={() => void barcodes.refetch()}/> : <>{!barcodes.data.items.length && <p className="field-help"><Text value="No barcodes for this product." /></p>}<ul className="metadata-list">{barcodes.data.items.slice(0, pageSize).map((item) => <li key={item.id}>{item.barcode}</li>)}</ul><Pager name="barcodes" offset={barcodeOffset} more={barcodes.data.items.length === requestSize} setOffset={setBarcodeOffset}/></>}<form className="metadata-inline-form" onSubmit={barcode.handleSubmit((values) => canWrite && addBarcode.mutate(values))}><Field label={tr("Barcode")} error={barcode.formState.errors.barcode?.message}><input className={fieldClass} disabled={!canWrite || detailBusy} {...barcode.register("barcode")}/></Field><button className="button" disabled={!canWrite || detailBusy}><Text value="Add barcode" /></button></form></section>
    <section><h3><Text value="Descriptive units" /></h3>{units.isPending ? <p role="status"><Text value="Loading units…" /></p> : units.isError ? <ErrorState name="units" retry={() => void units.refetch()}/> : <>{!units.data.items.length && <p className="field-help"><Text value="No descriptive units for this product." /></p>}<ul className="metadata-list">{units.data.items.slice(0, pageSize).map((item) => <li key={item.id}>{item.name}: {formatNumber(item.conversion_milli, locale)} {" "}<Text value="thousandths" /></li>)}</ul><Pager name="units" offset={unitOffset} more={units.data.items.length === requestSize} setOffset={setUnitOffset}/></>}<form className="metadata-inline-form" noValidate onSubmit={unit.handleSubmit((values) => canWrite && addUnit.mutate(values))}><Field label={tr("Unit name")} error={unit.formState.errors.name?.message}><input className={fieldClass} disabled={!canWrite || detailBusy} {...unit.register("name")}/></Field><Field label={tr("Conversion (thousandths)")} error={unit.formState.errors.conversion?.message}><input type="text" inputMode="numeric" className={fieldClass} disabled={!canWrite || detailBusy} {...unit.register("conversion")}/></Field><p className="field-help"><Text value="Descriptive only. Saving this does not change stock quantities, the base unit, or pricing." /></p><button className="button" disabled={!canWrite || detailBusy}><Text value="Add unit" /></button></form></section>
  </div>;
}
export function ProductMetadata() { const { organizationId } = useOrganization(); return <Workspace key={organizationId} organizationId={organizationId}/>; }
function Workspace({ organizationId }: {
    organizationId: string;
}) {
  const { t: tr } = useI18n();
    const client = useQueryClient();
    const [search, setSearch] = useState("");
    const [productOffset, setProductOffset] = useState(0);
    const [categoryOffset, setCategoryOffset] = useState(0);
    const [selected, setSelected] = useState("");
    const [productNotice, setProductNotice] = useState("");
    const [renameId, setRenameId] = useState("");
    const categoryCreate = useForm<z.infer<typeof categorySchema>>({ resolver: zodResolver(categorySchema), defaultValues: { name: "" } });
    const categoryRename = useForm<z.infer<typeof categorySchema>>({ resolver: zodResolver(categorySchema), defaultValues: { name: "" } });
    const organizations = useQuery({ queryKey: ["organizations"], queryFn: ({ signal }) => listWithSignal<Organization>("/organizations", "", signal) });
    const canWrite = organizations.isSuccess && ["organization_admin", "purchasing_manager"].includes(organizations.data?.items.find((item) => item.id === organizationId)?.role ?? "");
    const products = useQuery({ queryKey: ["products", organizationId, "metadata", search, productOffset], enabled: Boolean(organizationId), queryFn: ({ signal }) => listWithSignal<Product>(path("/products", { search, limit: requestSize, offset: productOffset }), organizationId, signal) });
    const categories = useQuery({ queryKey: ["product-metadata-categories", organizationId, categoryOffset], enabled: Boolean(organizationId), queryFn: ({ signal }) => listWithSignal<Category>(path("/product-categories", { limit: requestSize, offset: categoryOffset }), organizationId, signal) });
    const selectedProduct = useQuery({ queryKey: ["product", organizationId, selected], enabled: Boolean(organizationId && selected), queryFn: ({ signal }) => apiRequest<MaintainedProduct>(`/products/${encodeURIComponent(selected)}`, { organizationId, signal }), refetchOnWindowFocus: false });
    const refreshCategories = () => void client.invalidateQueries({ queryKey: ["product-metadata-categories", organizationId] });
    const create = useMutation({ mutationFn: ({ name }: z.infer<typeof categorySchema>) => apiRequest("/product-categories", { method: "POST", organizationId, body: { name } }), retry: false, onSuccess: () => { categoryCreate.reset(); refreshCategories(); } });
    const rename = useMutation({ mutationFn: ({ name }: z.infer<typeof categorySchema>) => apiRequest(`/product-categories/${renameId}`, { method: "PATCH", organizationId, body: { name } }), retry: false, onSuccess: () => { setRenameId(""); categoryRename.reset(); refreshCategories(); } });
    const productItems = products.data?.items.slice(0, pageSize) ?? [];
    const categoryItems = categories.data?.items.slice(0, pageSize) ?? [];
    const categoryBusy = create.isPending || rename.isPending;
    const product = productItems.find((item) => item.id === selected) ?? selectedProduct.data;
    return <section className="product-metadata panel" aria-labelledby="product-metadata-title"><div className="panel-heading"><h2 id="product-metadata-title"><Text value="Product metadata" /></h2><p><Text value="Categories, barcode identifiers, and descriptive units are managed per organization. Units do not convert stock or prices." /></p></div>{productNotice && <p className="success" role="status">{tr(productNotice)}</p>}{[create, rename].some((item) => item.isSuccess) && <p className="success" role="status"><Text value="Saved. The server returned the persisted metadata." /></p>}{[create, rename].find((item) => item.isError)?.error instanceof Error && <p className="form-error" role="alert">{<ErrorText error={[create, rename].find((item) => item.isError)?.error} />} {" "}<Text value="Resolve any conflict or server error, then try again." /></p>}<div className="metadata-layout"><section><h3><Text value="Products" /></h3><Field label={tr("Search products")}><input className={fieldClass} value={search} onChange={(event) => { setSearch(event.target.value); setProductOffset(0); setSelected(""); }}/></Field>{products.isPending ? <p role="status"><Text value="Loading products…" /></p> : products.isError ? <ErrorState name="products" retry={() => void products.refetch()}/> : <><Field label={tr("Product")}><select className={fieldClass} value={selected} onChange={(event) => { setSelected(event.target.value); setProductNotice(""); }}><option value=""><Text value="Select a product" /></option>{product && !productItems.some((item) => item.id === selected) && <option value={selected}>{product.name} ({product.sku}<Text value=") · selected outside these results" /></option>}{productItems.map((item) => <option key={item.id} value={item.id}>{item.sku ? tr("{p0} ({p1})", { p0: item.name, p1: item.sku }) : item.name}</option>)}</select></Field>{!productItems.length && <p className="field-help"><Text value="No products match this server search." /></p>}<Pager name="products" offset={productOffset} more={products.data?.items.length === requestSize} setOffset={setProductOffset}/></>}</section><section><h3><Text value="Categories" /></h3>{categories.isPending ? <p role="status"><Text value="Loading categories…" /></p> : categories.isError ? <ErrorState name="categories" retry={() => void categories.refetch()} /> : <><ul className="metadata-list">{categoryItems.map((item) => <li key={item.id}>{item.name}{canWrite && <button type="button" className="secondary-button" disabled={categoryBusy} onClick={() => { setRenameId(item.id); categoryRename.reset({ name: item.name }); }}><Text value="Rename category" /></button>}</li>)}</ul>{!categoryItems.length && <p className="field-help"><Text value="No categories on this page." /></p>}<Pager name="categories" offset={categoryOffset} more={categories.data?.items.length === requestSize} setOffset={setCategoryOffset}/></>}{canWrite && <form className="metadata-inline-form" onSubmit={categoryCreate.handleSubmit((values) => create.mutate(values))}><Field label={tr("New category")} error={categoryCreate.formState.errors.name?.message}><input className={fieldClass} disabled={categoryBusy} {...categoryCreate.register("name")}/></Field><button className="button" disabled={categoryBusy}><Text value="Add category" /></button></form>}{canWrite && renameId && <form className="metadata-inline-form" onSubmit={categoryRename.handleSubmit((values) => rename.mutate(values))}><Field label={tr("Rename category")} error={categoryRename.formState.errors.name?.message}><input className={fieldClass} disabled={categoryBusy} {...categoryRename.register("name")}/></Field><button className="button" disabled={categoryBusy}><Text value="Save category name" /></button></form>}</section></div>{product && <ProductDetails key={product.id} organizationId={organizationId} product={product} categories={categoryItems} canWrite={canWrite} onProductSaved={(updated) => { setProductNotice(`Product ${updated.sku} details saved.`); }}/>}</section>;
}
