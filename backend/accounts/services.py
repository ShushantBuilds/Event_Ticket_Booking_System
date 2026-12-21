from django.contrib.auth import authenticate, get_user_model
from rest_framework.exceptions import AuthenticationFailed
from rest_framework_simplejwt.tokens import RefreshToken

# from accounts.models import User

User = get_user_model()


def generate_tokens_for_user(user: User) -> dict[str, str]:
    refresh = RefreshToken.for_user(user)
    refresh["email"] = user.email
    refresh["role"] = user.role
    return {
        "refresh": str(refresh),
        "access": str(refresh.access_token),
    }


def register_user(*, email: str, full_name: str, password: str) -> tuple[User, dict[str, str]]:
    user = User.objects.create_user(
        email=email,
        full_name=full_name,
        password=password,
        role=User.Role.USER,
    )
    tokens = generate_tokens_for_user(user)
    return user, tokens


def authenticate_user(*, email: str, password: str) -> tuple[User, dict[str, str]]:
    normalized_email = email.strip().lower()
    user = authenticate(email=normalized_email, password=password)
    if user is None or not user.is_active:
        raise AuthenticationFailed("Invalid email or password.")
    tokens = generate_tokens_for_user(user)
    return user, tokens