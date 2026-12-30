using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using OrderService.Application.Services;

namespace OrderService.Api.Controllers;

[ApiController]
[Route("orders")]
[Authorize]
public class OrdersController : ControllerBase
{
    private readonly OrderAppService _orders;
    private readonly IConfiguration _config;

    public OrdersController(OrderAppService orders, IConfiguration config)
    {
        _orders = orders;
        _config = config;
    }

    private int UserId => int.Parse(User.FindFirst("sub")?.Value
        ?? throw new UnauthorizedAccessException("Missing sub claim"));

    [HttpPost]
    public async Task<IActionResult> Create(CancellationToken ct)
    {
        var key = Request.Headers["Idempotency-Key"].ToString();
        if (string.IsNullOrWhiteSpace(key))
            return BadRequest(new { message = "Idempotency-Key header is required" });
        try
        {
            return Ok(await _orders.CreateAsync(UserId, key, ct));
        }
        catch (InvalidOperationException ex)
        {
            return BadRequest(new { message = ex.Message });
        }
    }

    [HttpGet]
    public async Task<IActionResult> List(CancellationToken ct) =>
        Ok(await _orders.ListAsync(UserId, ct));

    [HttpGet("{id:int}")]
    public async Task<IActionResult> Get(int id, CancellationToken ct)
    {
        var order = await _orders.GetAsync(UserId, id, ct);
        return order is null ? NotFound() : Ok(order);
    }

    [HttpPost("{id:int}/cancel")]
    public async Task<IActionResult> Cancel(int id, CancellationToken ct)
    {
        try
        {
            return Ok(await _orders.CancelAsync(UserId, id, ct));
        }
        catch (KeyNotFoundException) { return NotFound(); }
        catch (InvalidOperationException ex) { return BadRequest(new { message = ex.Message }); }
    }

    /// <summary>
    /// Payment is gated by Payments:RealEnabled (default false = mock).
    /// When real payment is enabled but not yet implemented, refuse clearly instead of
    /// silently marking an order paid.
    /// </summary>
    [HttpPost("{id:int}/pay")]
    public async Task<IActionResult> Pay(int id, CancellationToken ct)
    {
        if (_config.GetValue<bool>("Payments:RealEnabled"))
            return StatusCode(501, new { message = "Real payment is not implemented yet" });

        try
        {
            return Ok(await _orders.MarkPaidAsync(UserId, id, ct));
        }
        catch (KeyNotFoundException) { return NotFound(); }
        catch (InvalidOperationException ex) { return BadRequest(new { message = ex.Message }); }
    }
}
