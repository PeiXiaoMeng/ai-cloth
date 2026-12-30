using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using OrderService.Application.Abstractions;
using OrderService.Domain.Entities;

namespace OrderService.Application.Services;

public record OrderItemDto(int ItemId, string Title, string Image, decimal UnitPrice, int Quantity);
public record OrderDto(
    int Id, string OrderNo, int UserId, string Status, decimal TotalAmount,
    DateTime CreatedAt, DateTime? PaidAt, List<OrderItemDto> Items);

public class OrderAppService
{
    private readonly IOrderDbContext _db;

    public OrderAppService(IOrderDbContext db)
    {
        _db = db;
    }

    /// <summary>
    /// Create an order from the user's cart. Idempotent via the caller-supplied key:
    /// repeating the same key returns the existing order instead of creating a duplicate.
    /// </summary>
    public async Task<OrderDto> CreateAsync(int userId, string idempotencyKey, CancellationToken ct = default)
    {
        if (string.IsNullOrWhiteSpace(idempotencyKey))
            throw new ArgumentException("Idempotency-Key header is required", nameof(idempotencyKey));

        var existing = await _db.Orders
            .Include(o => o.Items)
            .FirstOrDefaultAsync(o => o.IdempotencyKey == idempotencyKey && o.UserId == userId, ct);
        if (existing is not null) return ToDto(existing);

        var cart = await _db.Carts
            .Include(c => c.Items)
            .FirstOrDefaultAsync(c => c.UserId == userId, ct);
        if (cart is null || cart.Items.Count == 0)
            throw new InvalidOperationException("Cart is empty");

        var order = new Order
        {
            OrderNo = GenerateOrderNo(),
            IdempotencyKey = idempotencyKey,
            UserId = userId,
            Status = OrderStatus.Created,
        };
        foreach (var ci in cart.Items)
        {
            order.Items.Add(new OrderItem
            {
                ItemId = ci.ItemId,
                TitleSnapshot = ci.TitleSnapshot,
                ImageSnapshot = ci.ImageSnapshot,
                UnitPrice = ci.UnitPrice,
                Quantity = ci.Quantity,
            });
        }
        order.TotalAmount = order.Items.Sum(i => i.UnitPrice * i.Quantity);

        _db.Orders.Add(order);
        _db.OutboxEvents.Add(new OutboxEvent
        {
            EventType = "order.created",
            AggregateId = order.OrderNo,
            Payload = JsonSerializer.Serialize(new { order.OrderNo, order.UserId, order.TotalAmount }),
        });

        cart.Items.Clear();
        cart.UpdatedAt = DateTime.UtcNow;
        await _db.SaveChangesAsync(ct);
        return ToDto(order);
    }

    public async Task<OrderDto?> GetAsync(int userId, int orderId, CancellationToken ct = default)
    {
        var order = await _db.Orders
            .Include(o => o.Items)
            .FirstOrDefaultAsync(o => o.Id == orderId && o.UserId == userId, ct);
        return order is null ? null : ToDto(order);
    }

    public async Task<List<OrderDto>> ListAsync(int userId, CancellationToken ct = default)
    {
        var orders = await _db.Orders
            .Include(o => o.Items)
            .Where(o => o.UserId == userId)
            .OrderByDescending(o => o.CreatedAt)
            .ToListAsync(ct);
        return orders.Select(ToDto).ToList();
    }

    public async Task<OrderDto> CancelAsync(int userId, int orderId, CancellationToken ct = default)
    {
        var order = await FindOwnedAsync(userId, orderId, ct);
        order.Cancel();
        AddEvent(order, "order.cancelled");
        await _db.SaveChangesAsync(ct);
        return ToDto(order);
    }

    /// <summary>
    /// Phase-1 payment: marks the order as paid directly (mock).
    /// Will be replaced by the WeChat Pay JSAPI + verified callback in a later step.
    /// </summary>
    public async Task<OrderDto> MarkPaidAsync(int userId, int orderId, CancellationToken ct = default)
    {
        var order = await FindOwnedAsync(userId, orderId, ct);
        order.MarkPaid();
        AddEvent(order, "order.paid");
        await _db.SaveChangesAsync(ct);
        return ToDto(order);
    }

    private async Task<Order> FindOwnedAsync(int userId, int orderId, CancellationToken ct)
    {
        var order = await _db.Orders
            .Include(o => o.Items)
            .FirstOrDefaultAsync(o => o.Id == orderId && o.UserId == userId, ct);
        return order ?? throw new KeyNotFoundException($"Order {orderId} not found");
    }

    private void AddEvent(Order order, string eventType)
    {
        _db.OutboxEvents.Add(new OutboxEvent
        {
            EventType = eventType,
            AggregateId = order.OrderNo,
            Payload = JsonSerializer.Serialize(new { order.OrderNo, order.UserId, Status = order.Status.ToString() }),
        });
    }

    private static string GenerateOrderNo() =>
        $"AC{DateTime.UtcNow:yyyyMMddHHmmss}{Random.Shared.Next(1000, 9999)}";

    private static OrderDto ToDto(Order o) => new(
        o.Id, o.OrderNo, o.UserId, o.Status.ToString(), o.TotalAmount,
        o.CreatedAt, o.PaidAt,
        o.Items.Select(i => new OrderItemDto(i.ItemId, i.TitleSnapshot, i.ImageSnapshot, i.UnitPrice, i.Quantity)).ToList());
}
