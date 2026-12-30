namespace OrderService.Domain.Entities;

/// <summary>
/// Outbox record written in the same DB transaction as an order state change.
/// A publisher relays these to Redis Stream / RabbitMQ for downstream consumers.
/// </summary>
public class OutboxEvent
{
    public long Id { get; set; }
    public string EventType { get; set; } = string.Empty;
    public string AggregateId { get; set; } = string.Empty;
    public string Payload { get; set; } = "{}";
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
    public DateTime? PublishedAt { get; set; }
}
