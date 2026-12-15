import { useEffect, useMemo, useState } from 'react'
import { supabase } from '../../lib/supabase'

type SelectedFoodOption = {
  groupId: string
  groupName: string
  choiceId: string
  choiceName: string
  price: number
}

type OrderItem = {
  id: number
  product_name: string
  quantity: number
  price: number
  subtotal: number
  selected_options: SelectedFoodOption[]
}

type Order = {
  id: number
  order_number: string | null
  customer_name: string
  customer_phone: string
  delivery_address: string
  total_amount: number
  order_status: string
  whatsapp_sent: boolean
  created_at: string
  order_items: OrderItem[]
}

const ORDER_STATUSES = [
  'pending',
  'confirmed',
  'preparing',
  'ready',
  'out_for_delivery',
  'delivered',
  'cancelled',
]

type PeriodFilter =
  | 'all'
  | 'yesterday'
  | '2days'
  | '3days'
  | '5days'
  | 'lastweek'

export default function AdminOrders() {
  const [orders, setOrders] = useState<Order[]>([])
  const [searchTerm, setSearchTerm] = useState('')
  const [selectedDate, setSelectedDate] = useState('')
  const [selectedPeriod, setSelectedPeriod] =
    useState<PeriodFilter>('all')
  const [dateSort, setDateSort] = useState<'newest' | 'oldest'>(
    'newest'
  )

  const [currentPage, setCurrentPage] = useState(1)
  const [pageSize, setPageSize] = useState('5')
  const [customPageSize, setCustomPageSize] = useState('25')

  const [loading, setLoading] = useState(true)
  const [errorMsg, setErrorMsg] = useState('')
  const [updatingOrderId, setUpdatingOrderId] =
    useState<number | null>(null)
  const [selectedOrderId, setSelectedOrderId] =
    useState<number | null>(null)

  useEffect(() => {
    fetchOrders()

    const channel = supabase
      .channel('admin-orders-realtime')
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'orders',
        },
        () => {
          fetchOrders()
        }
      )
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'orders',
        },
        () => {
          fetchOrders()
        }
      )
      .on(
        'postgres_changes',
        {
          event: 'DELETE',
          schema: 'public',
          table: 'orders',
        },
        () => {
          fetchOrders()
        }
      )
      .subscribe((status) => {
        console.log('ADMIN ORDERS REALTIME:', status)
      })

    return () => {
      supabase.removeChannel(channel)
    }
  }, [])

  const fetchOrders = async () => {
    setLoading(true)
    setErrorMsg('')

    try {
      const { data, error } = await supabase
        .from('orders')
        .select(`
          id,
          order_number,
          customer_name,
          customer_phone,
          delivery_address,
          total_amount,
          order_status,
          whatsapp_sent,
          created_at,
          order_items (
            id,
            product_name,
            quantity,
            price,
            subtotal,
            selected_options
          )
        `)
        .order('created_at', { ascending: false })

      if (error) {
        throw error
      }

      setOrders((data || []) as Order[])
    } catch (error) {
      console.error('ADMIN ORDERS ERROR:', error)
      setErrorMsg('Unable to load orders.')
    } finally {
      setLoading(false)
    }
  }

  // Filter and sort orders
  const filteredOrders = useMemo(() => {
    const search = searchTerm.trim().toLowerCase()

    const today = new Date()
    const todayStart = new Date(
      today.getFullYear(),
      today.getMonth(),
      today.getDate()
    )
    const tomorrowStart = new Date(todayStart)
    tomorrowStart.setDate(tomorrowStart.getDate() + 1)

    let periodStart: Date | null = null
    let periodEnd: Date | null = null

    if (selectedPeriod !== 'all') {
      periodEnd = new Date(tomorrowStart)

      if (selectedPeriod === 'lastweek') {
        periodStart = new Date(todayStart)
        periodStart.setDate(periodStart.getDate() - 6)
      } else {
        const daysAgo =
          selectedPeriod === 'yesterday'
            ? 1
            : selectedPeriod === '2days'
              ? 2
              : selectedPeriod === '3days'
                ? 3
                : 5

        periodStart = new Date(todayStart)
        periodStart.setDate(periodStart.getDate() - daysAgo)

        periodEnd = new Date(periodStart)
        periodEnd.setDate(periodEnd.getDate() + 1)
      }
    }

    const matchingOrders = orders.filter((order) => {
      const orderDate = new Date(order.created_at)

      if (selectedDate) {
        const year = orderDate.getFullYear()
        const month = String(orderDate.getMonth() + 1).padStart(
          2,
          '0'
        )
        const day = String(orderDate.getDate()).padStart(2, '0')

        if (`${year}-${month}-${day}` !== selectedDate) {
          return false
        }
      }

      if (
        periodStart &&
        periodEnd &&
        (orderDate < periodStart || orderDate >= periodEnd)
      ) {
        return false
      }

      if (!search) {
        return true
      }

      const orderNumber = String(
        order.order_number || order.id
      ).toLowerCase()

      const customerName = (
        order.customer_name || ''
      ).toLowerCase()

      const customerPhone = (
        order.customer_phone || ''
      ).toLowerCase()

      const orderStatus = (
        order.order_status || ''
      )
        .replace(/_/g, ' ')
        .toLowerCase()

      const deliveryAddress = (
        order.delivery_address || ''
      ).toLowerCase()

      const productNames = (
        order.order_items || []
      )
        .map((item) => item.product_name || '')
        .join(' ')
        .toLowerCase()

      return (
        orderNumber.includes(search) ||
        customerName.includes(search) ||
        customerPhone.includes(search) ||
        orderStatus.includes(search) ||
        deliveryAddress.includes(search) ||
        productNames.includes(search)
      )
    })

    return matchingOrders.sort((a, b) => {
      const dateA = new Date(a.created_at).getTime()
      const dateB = new Date(b.created_at).getTime()

      return dateSort === 'newest'
        ? dateB - dateA
        : dateA - dateB
    })
  }, [
    orders,
    searchTerm,
    selectedDate,
    selectedPeriod,
    dateSort,
  ])

  // Pagination
  const effectivePageSize =
    pageSize === 'custom'
      ? Math.max(
          1,
          Math.min(10000, Number(customPageSize) || 1)
        )
      : Number(pageSize)

  const totalPages = Math.max(
    1,
    Math.ceil(filteredOrders.length / effectivePageSize)
  )

  const paginatedOrders = filteredOrders.slice(
    (currentPage - 1) * effectivePageSize,
    currentPage * effectivePageSize
  )

  useEffect(() => {
    setCurrentPage(1)
  }, [
    searchTerm,
    selectedDate,
    selectedPeriod,
    dateSort,
    pageSize,
    customPageSize,
  ])

  useEffect(() => {
    if (currentPage > totalPages) {
      setCurrentPage(totalPages)
    }
  }, [currentPage, totalPages])

  const updateOrderStatus = async (
    orderId: number,
    newStatus: string
  ) => {
    setUpdatingOrderId(orderId)

    try {
      const { error } = await supabase
        .from('orders')
        .update({
          order_status: newStatus,
        })
        .eq('id', orderId)

      if (error) {
        throw error
      }

      setOrders((currentOrders) =>
        currentOrders.map((order) =>
          order.id === orderId
            ? {
                ...order,
                order_status: newStatus,
              }
            : order
        )
      )
    } catch (error) {
      console.error('UPDATE ORDER STATUS ERROR:', error)
      alert('Unable to update the order status.')
    } finally {
      setUpdatingOrderId(null)
    }
  }

  const formatStatus = (status: string) => {
    return status
      .replace(/_/g, ' ')
      .replace(/\b\w/g, (letter) => letter.toUpperCase())
  }

  const clearFilters = () => {
    setSearchTerm('')
    setSelectedDate('')
    setSelectedPeriod('all')
    setCurrentPage(1)
  }

  const selectedOrder = orders.find(
    (order) => order.id === selectedOrderId
  )

  if (loading) {
    return (
      <div className="flex min-h-[40vh] items-center justify-center bg-amber-50 p-4 sm:p-6">
        <div className="rounded-2xl border border-amber-200 bg-white px-6 py-8 text-center shadow-sm">
          <div className="mx-auto mb-3 h-8 w-8 animate-spin rounded-full border-4 border-amber-200 border-t-red-600" />
          <p className="font-semibold text-gray-800">
            Loading orders...
          </p>
        </div>
      </div>
    )
  }

  if (errorMsg) {
    return (
      <div className="min-h-[40vh] bg-amber-50 p-4 sm:p-6">
        <div className="mx-auto max-w-2xl rounded-2xl border border-red-200 bg-white p-5 shadow-sm sm:p-6">
          <p className="font-medium text-red-700">
            {errorMsg}
          </p>

          <button
            onClick={fetchOrders}
            className="mt-4 rounded-lg bg-yellow-400 px-4 py-2.5 font-semibold text-red-900 transition hover:bg-yellow-300 focus:outline-none focus:ring-2 focus:ring-red-500 focus:ring-offset-2"
          >
            Try Again
          </button>
        </div>
      </div>
    )
  }

  // Individual order details page
  if (selectedOrder) {
    const order = selectedOrder

    return (
      <div className="min-h-screen min-w-0 bg-amber-50/70 p-3 sm:p-5 lg:p-7">
        <div className="mx-auto w-full max-w-4xl min-w-0">
          <div className="mb-5 rounded-2xl bg-red-700 p-4 text-white shadow-sm sm:p-6">
            <button
              type="button"
              onClick={() => setSelectedOrderId(null)}
              className="mb-4 rounded-lg bg-white/15 px-4 py-2 text-sm font-semibold text-white transition hover:bg-white/25"
            >
              ← Back to Orders
            </button>

            <p className="mb-1 text-xs font-bold uppercase tracking-[0.18em] text-yellow-300">
              YELO BISTRO
            </p>

            <h2 className="break-words text-2xl font-extrabold sm:text-3xl">
              Order Details
            </h2>

            <p className="mt-1 text-sm text-red-100">
              {order.order_number || `#${order.id}`}
            </p>
          </div>

          <div className="rounded-2xl border border-amber-200 bg-white p-4 shadow-sm sm:p-6">
            {/* Order Information */}
            <div className="mb-5 flex flex-col gap-3 border-b border-amber-100 pb-5 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h3 className="text-lg font-extrabold text-red-800">
                  {order.order_number || `#${order.id}`}
                </h3>

                <p className="mt-1 text-sm text-gray-500">
                  {new Date(order.created_at).toLocaleString()}
                </p>
              </div>

              <div className="w-full sm:w-auto">
                <label
                  htmlFor="order-detail-status"
                  className="mb-2 block text-sm font-semibold text-gray-800"
                >
                  Update Order Status
                </label>

                <select
                  id="order-detail-status"
                  value={order.order_status}
                  onChange={(e) =>
                    updateOrderStatus(order.id, e.target.value)
                  }
                  disabled={updatingOrderId === order.id}
                  className="w-full rounded-xl border border-amber-300 bg-yellow-50 px-3 py-2.5 text-sm font-semibold text-red-800 outline-none focus:border-red-500 focus:ring-2 focus:ring-red-100 disabled:opacity-50 sm:w-auto"
                >
                  {ORDER_STATUSES.map((status) => (
                    <option key={status} value={status}>
                      {formatStatus(status)}
                    </option>
                  ))}
                </select>

                {updatingOrderId === order.id && (
                  <p className="mt-2 text-sm font-medium text-red-700">
                    Updating order status...
                  </p>
                )}
              </div>
            </div>

            {/* Customer Information */}
            <div className="mb-5 border-b border-amber-100 pb-5">
              <h4 className="mb-3 font-bold text-gray-900">
                Customer Information
              </h4>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <p className="text-xs font-semibold uppercase text-gray-500">
                    Customer Name
                  </p>
                  <p className="mt-1 break-words font-medium text-gray-900">
                    {order.customer_name || 'Not provided'}
                  </p>
                </div>

                <div>
                  <p className="text-xs font-semibold uppercase text-gray-500">
                    Phone Number
                  </p>
                  <p className="mt-1 break-words font-medium text-gray-900">
                    {order.customer_phone || 'Not provided'}
                  </p>
                </div>

                <div className="sm:col-span-2">
                  <p className="text-xs font-semibold uppercase text-gray-500">
                    Delivery Address
                  </p>
                  <p className="mt-1 break-words font-medium text-gray-900">
                    {order.delivery_address || 'Not provided'}
                  </p>
                </div>
              </div>
            </div>

            {/* Items Ordered */}
            <div>
              <h4 className="mb-4 font-bold text-gray-900">
                Items Ordered
              </h4>

              <div className="space-y-4">
                {order.order_items?.map((item) => (
                  <div
                    key={item.id}
                    className="rounded-xl border border-amber-100 p-3 sm:p-4"
                  >
                    <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                      <div className="min-w-0">
                        <p className="break-words font-semibold text-gray-900">
                          {item.product_name}
                        </p>

                        <p className="mt-1 text-sm text-gray-500">
                          Quantity: {item.quantity}
                        </p>

                        <p className="mt-1 text-sm text-gray-500">
                          Unit price: ₦
                          {Number(item.price).toLocaleString()}
                        </p>
                      </div>

                      <p className="whitespace-nowrap font-bold text-red-700">
                        ₦
                        {Number(item.subtotal).toLocaleString()}
                      </p>
                    </div>

                    {item.selected_options &&
                      item.selected_options.length > 0 && (
                        <div className="mt-3 rounded-lg bg-amber-50 p-3">
                          <p className="text-sm font-semibold text-gray-700">
                            Customizations:
                          </p>

                          <div className="mt-2 space-y-2">
                            {item.selected_options.map((option) => (
                              <div
                                key={`${option.groupId}-${option.choiceId}`}
                                className="flex flex-wrap justify-between gap-x-3 gap-y-1 text-sm text-gray-600"
                              >
                                <span className="break-words">
                                  + {option.choiceName}
                                </span>

                                {option.price > 0 && (
                                  <span className="whitespace-nowrap">
                                    ₦
                                    {Number(
                                      option.price
                                    ).toLocaleString()}
                                  </span>
                                )}
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                  </div>
                ))}
              </div>
            </div>

            {/* Order Total */}
            <div className="mt-5 flex items-center justify-between gap-3 border-t border-amber-100 pt-5">
              <span className="font-bold text-gray-900">
                Order Total
              </span>

              <span className="whitespace-nowrap text-xl font-extrabold text-red-700">
                ₦
                {Number(order.total_amount).toLocaleString()}
              </span>
            </div>
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="min-h-screen min-w-0 bg-amber-50/70 p-3 sm:p-5 lg:p-7">
      <div className="mx-auto w-full max-w-7xl min-w-0">
        {/* Page Header */}
        <div className="mb-5 flex flex-col gap-4 rounded-2xl bg-red-700 p-4 text-white shadow-sm sm:mb-6 sm:flex-row sm:items-center sm:justify-between sm:p-6">
          <div>
            <p className="mb-1 text-xs font-bold uppercase tracking-[0.18em] text-yellow-300">
              YELO BISTRO
            </p>

            <h2 className="text-2xl font-extrabold sm:text-3xl">
              Orders
            </h2>

            <p className="mt-1 text-sm text-red-100">
              Manage and track customer orders
            </p>
          </div>

          <button
            onClick={fetchOrders}
            className="w-full rounded-xl bg-yellow-400 px-5 py-3 text-sm font-bold text-red-900 shadow-sm transition hover:bg-yellow-300 focus:outline-none focus:ring-2 focus:ring-yellow-200 focus:ring-offset-2 focus:ring-offset-red-700 sm:w-auto"
          >
            Refresh Orders
          </button>
        </div>

        {/* Search and Filters */}
        <div className="mb-6 rounded-2xl border border-amber-200 bg-white p-4 shadow-sm sm:p-5">
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(170px,0.9fr)_minmax(220px,1fr)_minmax(170px,0.8fr)]">
            {/* Search */}
            <div className="min-w-0">
              <label
                htmlFor="orders-search"
                className="mb-2 block text-sm font-semibold text-gray-800"
              >
                Search orders
              </label>

              <div className="relative">
                <input
                  id="orders-search"
                  type="search"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder="Customer, phone, order number, status or food..."
                  aria-label="Search customer orders"
                  className="w-full rounded-xl border border-gray-300 bg-white px-4 py-3 pr-16 text-sm outline-none transition placeholder:text-gray-400 focus:border-red-500 focus:ring-2 focus:ring-red-100"
                />

                {searchTerm && (
                  <button
                    type="button"
                    onClick={() => setSearchTerm('')}
                    aria-label="Clear search"
                    className="absolute right-3 top-1/2 -translate-y-1/2 rounded-md px-2 py-1 text-sm font-semibold text-red-700 hover:bg-red-50"
                  >
                    Clear
                  </button>
                )}
              </div>
            </div>

            {/* Period Filter */}
            <div className="min-w-0">
              <label
                htmlFor="orders-period"
                className="mb-2 block text-sm font-semibold text-gray-800"
              >
                Filter by period
              </label>

              <select
                id="orders-period"
                value={selectedPeriod}
                onChange={(e) => {
                  setSelectedPeriod(e.target.value as PeriodFilter)
                  setSelectedDate('')
                  setCurrentPage(1)
                }}
                className="w-full rounded-xl border border-gray-300 bg-white px-3 py-3 text-sm outline-none transition focus:border-red-500 focus:ring-2 focus:ring-red-100"
              >
                <option value="all">All Orders</option>
                <option value="yesterday">Yesterday</option>
                <option value="2days">2 Days Ago</option>
                <option value="3days">3 Days Ago</option>
                <option value="5days">5 Days Ago</option>
                <option value="lastweek">Last Week (7 Days)</option>
              </select>
            </div>

            {/* Specific Date Picker */}
            <div className="min-w-0">
              <label
                htmlFor="orders-date"
                className="mb-2 block text-sm font-semibold text-gray-800"
              >
                Find orders for a day
              </label>

              <input
                id="orders-date"
                type="date"
                value={selectedDate}
                onChange={(e) => {
                  setSelectedDate(e.target.value)
                  setSelectedPeriod('all')
                  setCurrentPage(1)
                }}
                className="w-full min-w-0 rounded-xl border border-gray-300 bg-white px-3 py-3 text-sm outline-none transition focus:border-red-500 focus:ring-2 focus:ring-red-100"
              />
            </div>

            {/* Sorting */}
            <div className="min-w-0">
              <label
                htmlFor="orders-sort"
                className="mb-2 block text-sm font-semibold text-gray-800"
              >
                Sort by time
              </label>

              <select
                id="orders-sort"
                value={dateSort}
                onChange={(e) =>
                  setDateSort(
                    e.target.value as 'newest' | 'oldest'
                  )
                }
                className="w-full rounded-xl border border-gray-300 bg-white px-3 py-3 text-sm outline-none transition focus:border-red-500 focus:ring-2 focus:ring-red-100"
              >
                <option value="newest">Newest first</option>
                <option value="oldest">Oldest first</option>
              </select>
            </div>
          </div>

          {/* Filter Summary */}
          <div className="mt-4 flex flex-col gap-3 border-t border-amber-100 pt-4 sm:flex-row sm:items-center sm:justify-between">
            <p
              className="text-sm text-gray-600"
              aria-live="polite"
            >
              Showing{' '}
              <span className="font-bold text-red-700">
                {filteredOrders.length}
              </span>{' '}
              of{' '}
              <span className="font-semibold">
                {orders.length}
              </span>{' '}
              orders
              {selectedDate
                ? ` for ${new Date(
                    `${selectedDate}T00:00:00`
                  ).toLocaleDateString()}`
                : ''}
            </p>

            {(searchTerm ||
              selectedDate ||
              selectedPeriod !== 'all') && (
              <button
                type="button"
                onClick={clearFilters}
                className="w-full rounded-lg border border-red-200 px-4 py-2 text-sm font-semibold text-red-700 transition hover:bg-red-50 sm:w-auto"
              >
                Clear Filters
              </button>
            )}
          </div>
        </div>

        {/* Orders List */}
        {orders.length === 0 ? (
          <div className="rounded-2xl border border-amber-200 bg-white px-4 py-10 text-center shadow-sm">
            <p className="font-semibold text-gray-700">
              No orders have been placed yet.
            </p>
          </div>
        ) : filteredOrders.length === 0 ? (
          <div className="rounded-2xl border border-amber-200 bg-white px-4 py-10 text-center shadow-sm">
            <p className="font-semibold text-red-800">
              No matching orders found.
            </p>

            <p className="mt-2 text-sm text-gray-500">
              Try another customer name, phone number, order number,
              status, food item or date.
            </p>

            <button
              onClick={clearFilters}
              className="mt-4 rounded-lg bg-yellow-400 px-4 py-2 font-semibold text-red-900 transition hover:bg-yellow-300"
            >
              Clear Filters
            </button>
          </div>
        ) : (
          <>
            {/* Desktop Orders Table */}
            <div className="hidden overflow-hidden rounded-2xl border border-amber-200 bg-white shadow-sm md:block">
              <div className="overflow-hidden">
                <table className="w-full table-fixed text-left">
                  <thead className="bg-red-700 text-white">
                    <tr>
                      <th className="w-[14%] px-4 py-4 text-sm font-bold">
                        Order ID
                      </th>
                      <th className="w-[18%] px-4 py-4 text-sm font-bold">
                        Date
                      </th>
                      <th className="w-[17%] px-4 py-4 text-sm font-bold">
                        Status
                      </th>
                      <th className="w-[22%] px-4 py-4 text-sm font-bold">
                        Food Item
                      </th>
                      <th className="w-[13%] px-4 py-4 text-sm font-bold">
                        Price
                      </th>
                      <th className="w-[16%] px-4 py-4 text-center text-sm font-bold">
                        Order Details
                      </th>
                    </tr>
                  </thead>

                  <tbody>
                    {paginatedOrders.map((order) => {
                      const isPending =
                        order.order_status === 'pending'

                      const foodNames =
                        order.order_items
                          ?.map(
                            (item) =>
                              `${item.product_name} × ${item.quantity}`
                          )
                          .join(', ') || 'No items'

                      return (
                        <tr
                          key={order.id}
                          className={`border-b border-amber-100 transition last:border-b-0 ${
                            isPending
                              ? 'bg-red-100 hover:bg-red-200'
                              : 'hover:bg-amber-50'
                          }`}
                        >
                          <td className="break-words px-4 py-4 text-sm font-bold text-red-800">
                            {order.order_number || `#${order.id}`}
                          </td>

                          <td className="px-4 py-4 text-sm text-gray-600">
                            {new Date(
                              order.created_at
                            ).toLocaleDateString()}
                            <p className="mt-1 text-xs text-gray-400">
                              {new Date(
                                order.created_at
                              ).toLocaleTimeString([], {
                                hour: '2-digit',
                                minute: '2-digit',
                              })}
                            </p>
                          </td>

                          <td className="px-4 py-4">
                            <span
                              className={`inline-flex rounded-full px-3 py-1 text-xs font-bold capitalize ${
                                isPending
                                  ? 'bg-red-200 text-red-800'
                                  : order.order_status === 'delivered'
                                    ? 'bg-green-100 text-green-800'
                                    : order.order_status === 'cancelled'
                                      ? 'bg-gray-200 text-gray-700'
                                      : 'bg-yellow-100 text-yellow-800'
                              }`}
                            >
                              {formatStatus(order.order_status)}
                            </span>
                          </td>

                          <td className="break-words px-4 py-4 text-sm text-gray-700">
                            {foodNames}
                          </td>

                          <td className="whitespace-nowrap px-4 py-4 text-sm font-bold text-red-700">
                            ₦
                            {Number(
                              order.total_amount
                            ).toLocaleString()}
                          </td>

                          <td className="px-4 py-4 text-center">
                            <button
                              type="button"
                              onClick={() =>
                                setSelectedOrderId(order.id)
                              }
                              className="rounded-lg bg-red-700 px-3 py-2 text-xs font-bold text-white transition hover:bg-red-800"
                            >
                              View Details
                            </button>
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Mobile Orders List */}
            <div className="space-y-3 md:hidden">
              {paginatedOrders.map((order) => {
                const isPending =
                  order.order_status === 'pending'

                return (
                  <div
                    key={order.id}
                    className={`min-w-0 rounded-xl border border-amber-200 border-l-4 p-4 shadow-sm ${
                      isPending
                        ? 'border-l-red-600 bg-red-100'
                        : 'border-l-amber-400 bg-white'
                    }`}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="break-words font-extrabold text-red-800">
                          {order.order_number || `#${order.id}`}
                        </p>

                        <p className="mt-1 text-xs text-gray-500">
                          {new Date(
                            order.created_at
                          ).toLocaleString()}
                        </p>
                      </div>

                      <span
                        className={`rounded-full px-3 py-1 text-xs font-bold capitalize ${
                          isPending
                            ? 'bg-red-200 text-red-800'
                            : order.order_status === 'delivered'
                              ? 'bg-green-100 text-green-800'
                              : order.order_status === 'cancelled'
                                ? 'bg-gray-200 text-gray-700'
                                : 'bg-yellow-100 text-yellow-800'
                        }`}
                      >
                        {formatStatus(order.order_status)}
                      </span>
                    </div>

                    <div className="mt-3 space-y-2 border-t border-amber-200 pt-3">
                      <p className="break-words text-sm text-gray-700">
                        <span className="font-semibold">Customer:</span>{' '}
                        {order.customer_name}
                      </p>

                      <p className="break-words text-sm text-gray-700">
                        <span className="font-semibold">Phone:</span>{' '}
                        {order.customer_phone}
                      </p>

                      <p className="break-words text-sm text-gray-700">
                        <span className="font-semibold">Items:</span>{' '}
                        {order.order_items
                          ?.map(
                            (item) =>
                              `${item.product_name} × ${item.quantity}`
                          )
                          .join(', ') || 'No items'}
                      </p>

                      <div className="flex items-center justify-between gap-3 pt-1">
                        <span className="font-bold text-red-700">
                          ₦
                          {Number(
                            order.total_amount
                          ).toLocaleString()}
                        </span>

                        <button
                          type="button"
                          onClick={() =>
                            setSelectedOrderId(order.id)
                          }
                          className="rounded-lg bg-red-700 px-4 py-2 text-xs font-bold text-white transition hover:bg-red-800"
                        >
                          View Details
                        </button>
                      </div>
                    </div>
                  </div>
                )
              })}
            </div>

            {/* Pagination */}
            <div className="mt-5 flex flex-col gap-4 rounded-2xl border border-amber-200 bg-white p-4 shadow-sm sm:p-5">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <p className="text-sm text-gray-600">
                  Showing{' '}
                  <span className="font-bold text-red-700">
                    {filteredOrders.length === 0
                      ? 0
                      : (currentPage - 1) * effectivePageSize + 1}
                  </span>{' '}
                  to{' '}
                  <span className="font-bold text-red-700">
                    {Math.min(
                      currentPage * effectivePageSize,
                      filteredOrders.length
                    )}
                  </span>{' '}
                  of{' '}
                  <span className="font-bold text-gray-900">
                    {filteredOrders.length}
                  </span>{' '}
                  orders
                </p>

                <div className="flex flex-wrap items-center gap-2">
                  <label
                    htmlFor="orders-page-size"
                    className="text-sm font-semibold text-gray-700"
                  >
                    Show:
                  </label>

                  <select
                    id="orders-page-size"
                    value={pageSize}
                    onChange={(e) => {
                      setPageSize(e.target.value)
                      setCurrentPage(1)
                    }}
                    className="rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm outline-none focus:border-red-500 focus:ring-2 focus:ring-red-100"
                  >
                    <option value="5">5</option>
                    <option value="10">10</option>
                    <option value="15">15</option>
                    <option value="20">20</option>
                    <option value="custom">Custom</option>
                  </select>

                  {pageSize === 'custom' && (
                    <input
                      type="number"
                      min="1"
                      max="10000"
                      value={customPageSize}
                      onChange={(e) => {
                        setCustomPageSize(e.target.value)
                        setCurrentPage(1)
                      }}
                      aria-label="Custom number of orders per page"
                      placeholder="Enter number"
                      className="w-28 rounded-lg border border-gray-300 px-3 py-2 text-sm outline-none focus:border-red-500 focus:ring-2 focus:ring-red-100"
                    />
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-center gap-2 border-t border-amber-100 pt-4 sm:justify-end">
                <button
                  type="button"
                  onClick={() =>
                    setCurrentPage((page) => Math.max(1, page - 1))
                  }
                  disabled={currentPage === 1}
                  className="rounded-lg border border-gray-300 px-3 py-2 text-sm font-semibold text-gray-700 transition hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  Previous
                </button>

                {Array.from(
                  { length: totalPages },
                  (_, index) => index + 1
                )
                  .filter((page) => {
                    return (
                      page === 1 ||
                      page === totalPages ||
                      Math.abs(page - currentPage) <= 1
                    )
                  })
                  .map((page, index, pages) => (
                    <span
                      key={page}
                      className="contents"
                    >
                      {index > 0 &&
                        page - pages[index - 1] > 1 && (
                          <span className="px-1 text-gray-400">
                            ...
                          </span>
                        )}

                      <button
                        type="button"
                        onClick={() => setCurrentPage(page)}
                        aria-label={`Go to page ${page}`}
                        aria-current={
                          currentPage === page ? 'page' : undefined
                        }
                        className={`min-w-9 rounded-lg px-3 py-2 text-sm font-bold transition ${
                          currentPage === page
                            ? 'bg-red-700 text-white'
                            : 'border border-gray-300 text-gray-700 hover:bg-gray-50'
                        }`}
                      >
                        {page}
                      </button>
                    </span>
                  ))}

                <button
                  type="button"
                  onClick={() =>
                    setCurrentPage((page) =>
                      Math.min(totalPages, page + 1)
                    )
                  }
                  disabled={currentPage === totalPages}
                  className="rounded-lg border border-gray-300 px-3 py-2 text-sm font-semibold text-gray-700 transition hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  Next
                </button>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  )
}