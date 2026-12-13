using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Identity.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore;

namespace BM2.Server.Data;

/// <summary>
/// Identity 10.0.16+ lists passkeys with JSON_VALUE/OPENJSON, which SQL Server 2012 does not have,
/// so the JSON column is loaded whole and read here.
/// </summary>
public sealed class AppUserStore(AppDbContext context, IdentityErrorDescriber? describer = null)
    : UserStore<ApplicationUser, IdentityRole<Guid>, AppDbContext, Guid>(context, describer)
{
    public override async Task<IList<UserPasskeyInfo>> GetPasskeysAsync(ApplicationUser user, CancellationToken cancellationToken)
    {
        ThrowIfDisposed();
        ArgumentNullException.ThrowIfNull(user);

        var passkeys = await Context.Set<IdentityUserPasskey<Guid>>()
            .AsNoTracking()
            .Where(p => p.UserId == user.Id)
            .ToListAsync(cancellationToken);

        return passkeys
            .Select(p => new UserPasskeyInfo(
                p.CredentialId, p.Data.PublicKey, p.Data.CreatedAt, p.Data.SignCount, p.Data.Transports, p.Data.IsUserVerified,
                p.Data.IsBackupEligible, p.Data.IsBackedUp, p.Data.AttestationObject, p.Data.ClientDataJson) { Name = p.Data.Name })
            .ToList();
    }
}
