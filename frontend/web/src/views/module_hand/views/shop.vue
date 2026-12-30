<template>
  <div class="shop-container">
    <header class="shop-header">
      <div>
        <h1 class="title">{{ $t('shop.title') }}</h1>
        <p class="subtitle">{{ $t('shop.subtitle') }}</p>
      </div>
      <div class="balance-pill card">
        <span>{{ $t('shop.balance', { amount: $t('shop.credits', { amount: formattedBalance }) }) }}</span>
      </div>
    </header>

    <div class="shop-layout">
      <section class="products-section">
        <p v-if="loading" class="muted">{{ $t('common.loading') }}</p>
        <p v-else-if="loadError" class="alert-error" role="alert">{{ loadError }}</p>
        <p v-else-if="!products.length" class="card muted">{{ $t('common.none') }}</p>
        <div v-else class="product-list">
          <article v-for="product in products" :key="product.id" class="product-card card">
            <img
              v-if="product.image_path && !brokenImages[product.id]"
              :src="product.image_path"
              :alt="product.name"
              class="product-image"
              @error="markBroken(product.id)"
            >
            <div v-else class="product-placeholder" aria-hidden="true">{{ product.name[0] }}</div>

            <div class="product-body">
              <h2 class="product-name">{{ product.name }}</h2>
              <p v-if="product.description" class="product-desc">{{ product.description }}</p>
              <div class="product-meta">
                <span class="product-price">{{ $t('shop.credits', { amount: formatCredits(product.price) }) }}</span>
                <span class="badge">{{ $t('shop.stock', { quantity: product.stock_quantity }) }}</span>
              </div>
            </div>

            <button
              type="button"
              @click="addToCart(product)"
              :disabled="checkingOut || product.stock_quantity < 1 || cartQuantity(product.id) >= product.stock_quantity"
              class="btn-primary add-to-cart"
            >
              {{ product.stock_quantity < 1 ? $t('shop.outOfStock') : $t('shop.add') }}
            </button>
          </article>
        </div>
      </section>

      <aside class="shop-sidebar">
        <section class="cart card">
          <h2>{{ $t('shop.cart') }}</h2>
          <p v-if="!cart.length" class="muted">{{ $t('shop.emptyCart') }}</p>
          <ul v-else class="cart-list">
            <li v-for="item in cart" :key="item.id" class="cart-item">
              <div class="item-info">
                <strong>{{ item.name }}</strong>
                <span class="price">{{ $t('shop.credits', { amount: formatCredits(item.price * item.quantity) }) }}</span>
              </div>
              <div class="item-actions">
                <button
                  type="button"
                  :aria-label="$t('shop.less')"
                  @click="decreaseQuantity(item)"
                  :disabled="checkingOut"
                  class="btn-secondary qty-btn"
                >
                  -
                </button>
                <span class="quantity">{{ item.quantity }}</span>
                <button
                  type="button"
                  :aria-label="$t('shop.more')"
                  @click="increaseQuantity(item)"
                  :disabled="checkingOut || item.quantity >= item.stock_quantity"
                  class="btn-secondary qty-btn"
                >
                  +
                </button>
                <button
                  type="button"
                  @click="removeFromCart(item)"
                  :disabled="checkingOut"
                  class="btn-secondary remove-button"
                >
                  {{ $t('shop.remove') }}
                </button>
              </div>
            </li>
          </ul>
          <p class="total">{{ $t('shop.total', { amount: $t('shop.credits', { amount: formatCredits(totalPrice) }) }) }}</p>
          <button
            type="button"
            @click="checkout"
            :disabled="checkingOut || !cart.length"
            class="btn-primary checkout-button"
          >
            {{ $t('shop.checkout') }}
          </button>
          <p v-if="checkoutMessage" :class="checkoutSuccess ? 'alert-status' : 'alert-error'" role="status">
            {{ checkoutMessage }}
          </p>
        </section>

        <section class="orders card">
          <h2>{{ $t('shop.orders') }}</h2>
          <p v-if="loadingOrders" class="muted">{{ $t('common.loading') }}</p>
          <p v-else-if="!orders.length" class="muted">{{ $t('shop.noOrders') }}</p>
          <ul v-else class="order-list">
            <li v-for="order in orders" :key="order.id" class="order-item">
              <div class="order-head">
                <strong>{{ $t('shop.orderNumber', { id: order.id }) }}</strong>
                <span>{{ formatDate(order.createdAt) }}</span>
              </div>
              <ul class="order-lines">
                <li v-for="line in order.items" :key="line.id">
                  {{ line.name }} &times; {{ line.quantity }}
                </li>
              </ul>
              <small>{{ $t('shop.orderPaid', { amount: $t('shop.credits', { amount: formatCredits(order.totalPrice) }) }) }}</small>
            </li>
          </ul>
        </section>
      </aside>
    </div>
  </div>
</template>

<script setup>
import { computed, onMounted, reactive, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { errorKey } from '../i18n/index.js';
import { api, refreshProfile, user } from '../services/session.js';
import { apiDictionary, get_inf, set_inf } from './api.js';

const { t, locale } = useI18n();

const products = ref([]);
const cart = ref([]);
const orders = ref([]);
const requestKey = ref(createRequestKey());
const brokenImages = reactive({});

const checkingOut = ref(false);
const checkoutMessage = ref('');
const checkoutSuccess = ref(false);
const loading = ref(true);
const loadingOrders = ref(true);
const loadError = ref('');

function createRequestKey() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return Date.now().toString(36) + '-' + Math.random().toString(36).slice(2);
}

function resetRequestKey() {
  requestKey.value = createRequestKey();
}

function markBroken(id) {
  brokenImages[id] = true;
}

function formatCredits(value) {
  const num = Number(value ?? 0);
  return Number.isInteger(num) ? String(num) : num.toFixed(2);
}

const formattedBalance = computed(() => formatCredits(user.value?.currency ?? 0));

function formatDate(value) {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString(locale.value);
}

function cartQuantity(productId) {
  return cart.value.find((item) => item.id === productId)?.quantity ?? 0;
}

async function loadProducts() {
  loading.value = true;
  loadError.value = '';
  try {
    const response = await get_inf(apiDictionary.get_all_shop_item);
    products.value = response.data ?? [];
  } catch (error) {
    loadError.value = t(errorKey(error));
  } finally {
    loading.value = false;
  }
}

async function loadOrders() {
  loadingOrders.value = true;
  try {
    const { data } = await api.get('/api/shop/orders');
    orders.value = data.orders ?? [];
  } catch {
    orders.value = [];
  } finally {
    loadingOrders.value = false;
  }
}

const addToCart = (product) => {
  checkoutMessage.value = '';
  const existingItem = cart.value.find((item) => item.id === product.id);
  if (existingItem) {
    if (existingItem.quantity < product.stock_quantity) {
      existingItem.quantity += 1;
      resetRequestKey();
    }
  } else if (product.stock_quantity > 0) {
    cart.value.push({ ...product, quantity: 1 });
    resetRequestKey();
  }
};

const increaseQuantity = (product) => {
  const item = cart.value.find((entry) => entry.id === product.id);
  if (item && item.quantity < item.stock_quantity) {
    item.quantity += 1;
    resetRequestKey();
  }
};

const decreaseQuantity = (product) => {
  const item = cart.value.find((entry) => entry.id === product.id);
  if (item && item.quantity > 1) {
    item.quantity -= 1;
    resetRequestKey();
  } else {
    removeFromCart(product);
  }
};

const removeFromCart = (product) => {
  cart.value = cart.value.filter((item) => item.id !== product.id);
  resetRequestKey();
};

const totalPrice = computed(() => {
  const cents = cart.value.reduce((sum, item) => sum + Math.round(item.price * 100) * item.quantity, 0);
  return cents / 100;
});

const checkout = async () => {
  if (!cart.value.length || checkingOut.value) return;
  checkingOut.value = true;
  checkoutMessage.value = '';
  checkoutSuccess.value = false;
  const items = cart.value.map(({ id, quantity }) => ({ id, quantity }));
  try {
    const result = await set_inf(apiDictionary.buy_thing, { items, requestKey: requestKey.value });
    if (user.value) user.value.currency = result.currency;
    cart.value = [];
    resetRequestKey();
    checkoutSuccess.value = true;
    checkoutMessage.value = t('shop.paid', {
      amount: t('shop.credits', { amount: formatCredits(result.totalPrice) }),
    });
    await Promise.all([loadProducts(), loadOrders()]);
  } catch (error) {
    if (error?.response?.data?.code === 'ORDER_CONFLICT') {
      resetRequestKey();
    }
    checkoutSuccess.value = false;
    checkoutMessage.value = t(errorKey(error));
  } finally {
    checkingOut.value = false;
  }
};

onMounted(async () => {
  await Promise.all([refreshProfile(), loadProducts(), loadOrders()]);
});
</script>

<style scoped>
.shop-container {
  max-width: 1180px;
  margin: 0 auto;
  padding: 2rem 1.25rem;
}

.shop-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  flex-wrap: wrap;
  gap: 1rem;
  margin-bottom: 1.5rem;
}

.title {
  margin: 0 0 0.25rem;
}

.subtitle {
  margin: 0;
  color: var(--text-muted);
}

.balance-pill {
  padding: 0.75rem 1.25rem;
  font-weight: 700;
  color: var(--primary);
}

.shop-layout {
  display: grid;
  grid-template-columns: minmax(0, 2fr) minmax(290px, 1fr);
  gap: 1.5rem;
  align-items: start;
}

.product-list {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(230px, 1fr));
  gap: 1.25rem;
}

.product-card {
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  gap: 0.9rem;
}

.product-image,
.product-placeholder {
  width: 100%;
  height: 150px;
  border-radius: 8px;
  object-fit: cover;
  background: var(--surface-muted);
}

.product-placeholder {
  display: grid;
  place-items: center;
  font-size: 2.25rem;
  font-weight: 800;
  color: var(--primary);
  background: var(--primary-soft);
}

.product-name {
  margin: 0 0 0.35rem;
  font-size: 1.1rem;
}

.product-desc {
  margin: 0 0 0.75rem;
  font-size: 0.9rem;
  color: var(--text-muted);
}

.product-meta {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 0.5rem;
}

.product-price {
  font-weight: 700;
  color: var(--primary);
}

.shop-sidebar {
  display: grid;
  gap: 1.25rem;
}

.cart h2,
.orders h2 {
  margin-top: 0;
  font-size: 1.15rem;
}

.cart-list,
.order-list,
.order-lines {
  list-style: none;
  padding: 0;
  margin: 0;
}

.cart-item {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 0.5rem;
  padding: 0.6rem 0;
  border-bottom: 1px solid var(--border);
}

.item-info {
  display: grid;
  gap: 0.15rem;
}

.price {
  font-size: 0.85rem;
  color: var(--text-muted);
}

.item-actions {
  display: flex;
  align-items: center;
  gap: 0.35rem;
}

.qty-btn {
  padding: 0.25rem 0.55rem;
}

.remove-button {
  padding: 0.25rem 0.55rem;
  font-size: 0.85rem;
}

.total {
  font-weight: 700;
  text-align: right;
  margin: 1rem 0;
}

.checkout-button {
  width: 100%;
  margin-bottom: 0.75rem;
}

.order-item {
  padding: 0.75rem 0;
  border-bottom: 1px solid var(--border);
}

.order-item:last-child {
  border-bottom: none;
}

.order-head {
  display: flex;
  justify-content: space-between;
  gap: 0.5rem;
  font-size: 0.9rem;
}

.order-head span {
  color: var(--text-muted);
}

.order-lines {
  margin: 0.4rem 0;
  font-size: 0.9rem;
}

.muted {
  color: var(--text-muted);
}

@media (max-width: 900px) {
  .shop-layout {
    grid-template-columns: 1fr;
  }
}
</style>
