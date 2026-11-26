def raw(uid, email=None, providers=("password",), created="1700000000000", login=None,
        refresh=None, **extra):
    """A raw Identity Toolkit user record."""
    user = {"localId": uid, "createdAt": created,
            "providerUserInfo": [{"providerId": p} for p in providers]}
    if email:
        user["email"] = email
    if login:
        user["lastLoginAt"] = login
    if refresh:
        user["lastRefreshAt"] = refresh
    user.update(extra)
    return user
