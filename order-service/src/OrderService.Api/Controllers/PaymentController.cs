using Microsoft.AspNetCore.Mvc;

namespace OrderService.Api.Controllers;

/// <summary>
/// Exposes the server-side payment mode so the client can label mock vs. real payment.
/// Real payment is disabled by default (Payments:RealEnabled = false).
/// </summary>
[ApiController]
[Route("payments")]
public class PaymentController : ControllerBase
{
    private readonly IConfiguration _config;

    public PaymentController(IConfiguration config) => _config = config;

    [HttpGet("config")]
    public IActionResult GetConfig()
    {
        var realEnabled = _config.GetValue<bool>("Payments:RealEnabled");
        return Ok(new { realEnabled, mode = realEnabled ? "real" : "mock" });
    }
}
