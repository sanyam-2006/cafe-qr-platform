import { useState } from 'react';
import {
  formatCurrency,
  type MenuCategoryDTO,
  type MenuItemDTO,
  type RestaurantBranding,
} from '@cafe-qr/shared';
import { Trash2 } from 'lucide-react';

interface MenuManagerPanelProps {
  restaurant: RestaurantBranding;
  categories: MenuCategoryDTO[];
  items: MenuItemDTO[];
  onCreateCategory: (name: string) => Promise<void>;
  onCreateItem: (payload: {
    categoryId: string;
    name: string;
    description: string;
    price: number;
    isVeg: boolean;
  }) => Promise<void>;
  onToggleStock: (itemId: string, inStock: boolean) => Promise<void>;
  onDeleteItem: (itemId: string) => Promise<void>;
}

export function MenuManagerPanel({
  restaurant,
  categories,
  items,
  onCreateCategory,
  onCreateItem,
  onToggleStock,
  onDeleteItem,
}: MenuManagerPanelProps) {
  const [catName, setCatName] = useState('');
  const [categoryId, setCategoryId] = useState(categories[0]?.id ?? '');
  const [filterCategoryId, setFilterCategoryId] = useState<string>('ALL');
  const [itemName, setItemName] = useState('');
  const [itemDesc, setItemDesc] = useState('');
  const [itemPrice, setItemPrice] = useState('');
  const [isVeg, setIsVeg] = useState(true);

  async function handleAddCat(e: React.FormEvent) {
    e.preventDefault();
    if (!catName.trim()) return;
    await onCreateCategory(catName.trim());
    setCatName('');
  }

  async function handleAddItem(e: React.FormEvent) {
    e.preventDefault();
    const chosenCat = categoryId || categories[0]?.id;
    if (!chosenCat || !itemName.trim() || !Number(itemPrice)) return;
    await onCreateItem({
      categoryId: chosenCat,
      name: itemName.trim(),
      description: itemDesc.trim(),
      price: Number(itemPrice),
      isVeg,
    });
    setItemName('');
    setItemDesc('');
    setItemPrice('');
  }

  return (
    <div style={{ display: 'grid', gap: 18 }}>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 2fr', gap: 16 }}>
        <form onSubmit={handleAddCat} style={cardStyle}>
          <h3 style={{ margin: '0 0 10px', fontSize: 15, fontWeight: 800 }}>
            Add Category
          </h3>
          <input
            required
            placeholder="e.g. Shakes & Coolers"
            value={catName}
            onChange={(e) => setCatName(e.target.value)}
            style={inputStyle}
          />
          <button
            type="submit"
            style={{ ...btnStyle, background: restaurant.primaryColor }}
          >
            + Save Category
          </button>
        </form>

        <form onSubmit={handleAddItem} style={cardStyle}>
          <h3 style={{ margin: '0 0 10px', fontSize: 15, fontWeight: 800 }}>
            Add Menu Item
          </h3>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 110px', gap: 8 }}>
            <select
              value={categoryId || categories[0]?.id || ''}
              onChange={(e) => setCategoryId(e.target.value)}
              style={inputStyle}
            >
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
            <input
              required
              placeholder="Dish Name"
              value={itemName}
              onChange={(e) => setItemName(e.target.value)}
              style={inputStyle}
            />
            <input
              required
              type="number"
              min={1}
              placeholder="Price"
              value={itemPrice}
              onChange={(e) => setItemPrice(e.target.value)}
              style={inputStyle}
            />
          </div>
          <div style={{ display: 'flex', gap: 10, marginTop: 8, alignItems: 'center' }}>
            <input
              placeholder="Short description"
              value={itemDesc}
              onChange={(e) => setItemDesc(e.target.value)}
              style={{ ...inputStyle, flex: 1, marginTop: 0 }}
            />
            <label style={{ fontSize: 12, fontWeight: 700, display: 'flex', gap: 4 }}>
              <input
                type="checkbox"
                checked={isVeg}
                onChange={(e) => setIsVeg(e.target.checked)}
              />
              Veg
            </label>
            <button
              type="submit"
              style={{ ...btnStyle, marginTop: 0, background: restaurant.primaryColor }}
            >
              + Add Dish
            </button>
          </div>
        </form>
      </div>

      <div style={cardStyle}>
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 10, marginBottom: 12 }}>
          <h3 style={{ margin: 0, fontSize: 16, fontWeight: 800 }}>
            Live Menu Items ({items.filter((i) => filterCategoryId === 'ALL' || i.categoryId === filterCategoryId).length})
          </h3>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
            <button
              type="button"
              onClick={() => setFilterCategoryId('ALL')}
              style={{
                padding: '5px 12px',
                borderRadius: 999,
                border: '1px solid #d6d3d1',
                background: filterCategoryId === 'ALL' ? restaurant.primaryColor : '#fff',
                color: filterCategoryId === 'ALL' ? '#fff' : '#44403c',
                fontSize: 12,
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              All ({items.length})
            </button>
            {categories.map((cat) => {
              const count = items.filter((m) => m.categoryId === cat.id).length;
              const active = filterCategoryId === cat.id;
              return (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setFilterCategoryId(cat.id)}
                  style={{
                    padding: '5px 12px',
                    borderRadius: 999,
                    border: '1px solid #d6d3d1',
                    background: active ? restaurant.primaryColor : '#fff',
                    color: active ? '#fff' : '#44403c',
                    fontSize: 12,
                    fontWeight: 700,
                    cursor: 'pointer',
                  }}
                >
                  {cat.name} ({count})
                </button>
              );
            })}
          </div>
        </div>
        <div style={{ display: 'grid', gap: 8 }}>
          {items
            .filter((item) => filterCategoryId === 'ALL' || item.categoryId === filterCategoryId)
            .map((item) => (
            <div
              key={item.id}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                padding: '10px 12px',
                borderRadius: 12,
                border: '1px solid #f5f5f4',
                background: '#fafaf9',
              }}
            >
              <div>
                <strong>{item.name}</strong>{' '}
                <span style={{ color: '#78716c', fontSize: 12 }}>
                  ({formatCurrency(item.price, restaurant.currencySymbol)})
                </span>
                {item.description && (
                  <p style={{ margin: '2px 0 0', fontSize: 11, color: '#78716c' }}>
                    {item.description}
                  </p>
                )}
              </div>

              <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                <button
                  onClick={() => void onToggleStock(item.id, !item.inStock)}
                  style={{
                    padding: '5px 10px',
                    borderRadius: 8,
                    border: 'none',
                    fontSize: 12,
                    fontWeight: 700,
                    cursor: 'pointer',
                    background: item.inStock ? '#dcfce7' : '#fee2e2',
                    color: item.inStock ? '#166534' : '#991b1b',
                  }}
                >
                  {item.inStock ? 'In Stock' : 'Out of Stock'}
                </button>
                <button
                  onClick={() => void onDeleteItem(item.id)}
                  style={{
                    padding: 6,
                    borderRadius: 8,
                    border: '1px solid #e7e5e4',
                    background: '#fff',
                    cursor: 'pointer',
                    color: '#dc2626',
                  }}
                  aria-label="Delete item"
                >
                  <Trash2 size={14} />
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

const cardStyle: React.CSSProperties = {
  background: '#fff',
  borderRadius: 16,
  padding: 16,
  border: '1px solid #e7e5e4',
};

const inputStyle: React.CSSProperties = {
  width: '100%',
  boxSizing: 'border-box',
  padding: '8px 10px',
  borderRadius: 8,
  border: '1px solid #d6d3d1',
  fontSize: 13,
};

const btnStyle: React.CSSProperties = {
  marginTop: 10,
  padding: '8px 14px',
  borderRadius: 10,
  border: 'none',
  color: '#fff',
  fontWeight: 700,
  fontSize: 12,
  cursor: 'pointer',
};
