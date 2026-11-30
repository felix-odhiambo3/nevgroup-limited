
from datetime import timedelta

from django.db import transaction
from django.shortcuts import get_object_or_404
from django.utils import timezone

from rest_framework import serializers, status
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from .models import Visit, VisitService, ServiceAssignment
from .monitoring import get_active_staff_profile


class VisitServiceRemovalSerializer(serializers.Serializer):
    reason = serializers.CharField(
        required=True,
        allow_blank=False,
        max_length=1000,
    )

    def validate_reason(self, value):
        value = value.strip()

        if len(value) < 3:
            raise serializers.ValidationError(
                'Please provide a meaningful service removal reason.'
            )

        return value


class SupervisorRemoveVisitServiceView(APIView):
    """
    Allows the supervisor who added a service to remove it
    within 20 minutes of its addition.

    The service and its unfinished active employee assignments
    are soft-removed together. Completed assignments are preserved.
    """

    permission_classes = [IsAuthenticated]

    @transaction.atomic
    def post(self, request, visit_id, visit_service_id):
        if getattr(request.user, 'role', None) != 'SUPERVISOR':
            raise PermissionDenied(
                'Only supervisors can remove visit services.'
            )

        profile = get_active_staff_profile(request.user)

        serializer = VisitServiceRemovalSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        reason = serializer.validated_data['reason']

        # Lock the visit first to match the existing completion workflow.
        visit = get_object_or_404(
            Visit.objects.select_for_update(),
            pk=visit_id,
            branch_id=profile.branch_id,
        )

        if visit.status in (
            Visit.Status.COMPLETED,
            Visit.Status.CANCELLED,
        ):
            raise ValidationError({
                'detail': (
                    'Services cannot be removed from a completed '
                    'or cancelled visit.'
                )
            })

        visit_service = get_object_or_404(
            VisitService.objects.select_for_update(),
            pk=visit_service_id,
            visit_id=visit.pk,
        )

        if visit_service.is_removed:
            raise ValidationError({
                'detail': 'This service has already been removed.'
            })

        if visit_service.added_by_id != request.user.id:
            raise PermissionDenied(
                'Only the supervisor who added this service can remove it.'
            )

        now = timezone.now()
        removal_deadline = (
            visit_service.added_at + timedelta(minutes=20)
        )

        # Exactly 20 minutes is already outside the allowed window.
        if now >= removal_deadline:
            raise ValidationError({
                'detail': (
                    'The 20-minute removal window has expired. '
                    'A service can only be removed within 20 minutes '
                    'of being added.'
                )
            })

        # Soft-remove the service and preserve its audit details.
        visit_service.is_removed = True
        visit_service.removed_at = now
        visit_service.removed_by = request.user
        visit_service.removal_reason = reason
        visit_service.save(update_fields=[
            'is_removed',
            'removed_at',
            'removed_by',
            'removal_reason',
        ])

        # Also soft-remove unfinished active employee assignments.
        # Completed and previously removed assignments remain untouched.
        removed_assignments = ServiceAssignment.objects.filter(
            visit_service=visit_service,
            is_active=True,
            completed_at__isnull=True,
        ).update(
            is_active=False,
            removed_at=now,
            removed_by=request.user,
            removal_reason=(
                f'Service removed: {reason}'
            ),
        )

        return Response({
            'detail': 'Service successfully removed.',
            'visit_id': visit.pk,
            'visit_service_id': visit_service.pk,
            'service_name': visit_service.service_name,
            'removed_assignments_count': removed_assignments,
            'removed_at': now,
            'removal_reason': reason,
        }, status=status.HTTP_200_OK)
