
from pathlib import Path

path = Path("backend/visits/workflows.py")
source = path.read_text(encoding="utf-8")


def replace_once(old, new, label):
    global source

    count = source.count(old)

    if count != 1:
        raise SystemExit(
            f"STOP: {label}: expected 1 match, found {count}. "
            "No changes were written."
        )

    source = source.replace(old, new, 1)


# 1. Import Customer.
replace_once(
    "from vehicles.models import Vehicle, CreditAccount\n",
    "from vehicles.models import Customer, Vehicle, CreditAccount\n",
    "Customer model import",
)


# 2. Add customer details serializer.
replace_once(
    "class VehicleIntakeWorkflowSerializer(serializers.Serializer):\n",
    """class WorkflowCustomerDetailsSerializer(serializers.Serializer):
    full_name = serializers.CharField(max_length=150)
    phone_number = serializers.CharField(max_length=20)
    email = serializers.EmailField(
        required=False,
        allow_blank=True,
        default='',
    )

    def validate_full_name(self, value):
        value = ' '.join(value.strip().split())

        if not value:
            raise serializers.ValidationError(
                'Customer name is required.'
            )

        return value

    def validate_phone_number(self, value):
        value = value.strip()

        if not value:
            raise serializers.ValidationError(
                'Customer phone number is required.'
            )

        return value

    def validate_email(self, value):
        return value.strip()


class VehicleIntakeWorkflowSerializer(serializers.Serializer):
""",
    "customer details serializer",
)


# 3. Accept customer_details in the check-in request.
replace_once(
    "    vehicle = serializers.DictField(required=False)\n\n"
    "    branch_id = serializers.IntegerField(\n",
    """    vehicle = serializers.DictField(required=False)

    customer_details = WorkflowCustomerDetailsSerializer(
        required=False,
    )

    branch_id = serializers.IntegerField(
""",
    "customer_details request field",
)


# 4. Resolve or create the customer inside the atomic workflow.
replace_once(
    "        data = input_serializer.validated_data\n\n"
    "        payment_mode = data.get(\n",
    """        data = input_serializer.validated_data

        customer = None
        customer_created = False
        customer_details = data.get('customer_details')

        if customer_details is not None:
            if role not in {'SUPERVISOR', 'DETAILER'}:
                raise PermissionDenied(
                    'Your account cannot add customer details during check-in.'
                )

            customer, customer_created = Customer.objects.get_or_create(
                phone_number=customer_details['phone_number'],
                defaults={
                    'full_name': customer_details['full_name'],
                    'email': customer_details.get('email', ''),
                },
            )

            if not customer.is_active:
                raise ValidationError({
                    'customer_details': (
                        'This customer profile is inactive. '
                        'Ask an administrator to reactivate it.'
                    )
                })

        payment_mode = data.get(
""",
    "customer lookup",
)


# 5. Link the customer to the vehicle without replacing another customer.
replace_once(
    """        # Saving the new vehicle inside this atomic transaction is safe:
        # any later validation failure rolls the vehicle creation back.
        if is_new_vehicle:
            vehicle = vehicle_serializer.save()

        if payment_mode == Visit.PaymentMode.CREDIT:
""",
    """        # Attach the resolved customer to the vehicle.
        if customer is not None:
            if is_new_vehicle:
                submitted_customer = (
                    vehicle_serializer.validated_data.get('customer')
                )

                if (
                    submitted_customer is not None
                    and submitted_customer.pk != customer.pk
                ):
                    raise ValidationError({
                        'customer_details': (
                            'The vehicle and customer details refer to '
                            'different customers.'
                        )
                    })

                vehicle = vehicle_serializer.save(customer=customer)

            else:
                if (
                    vehicle.customer_id is not None
                    and vehicle.customer_id != customer.pk
                ):
                    raise ValidationError({
                        'customer_details': (
                            'This vehicle is already linked to a different '
                            'customer. Its existing customer link was not changed.'
                        )
                    })

                if vehicle.customer_id is None:
                    vehicle.customer = customer
                    vehicle.save(update_fields=['customer'])

        # Saving the new vehicle inside this atomic transaction is safe:
        # any later validation failure rolls the vehicle creation back.
        if is_new_vehicle and customer is None:
            vehicle = vehicle_serializer.save()

        if payment_mode == Visit.PaymentMode.CREDIT:
""",
    "vehicle customer linking",
)


# 6. Return customer information in the response.
replace_once(
    "                'vehicle_created': is_new_vehicle,\n"
    "                'vehicle_id': vehicle.pk,\n"
    "                'visit': VisitSerializer(\n",
    """                'vehicle_created': is_new_vehicle,
                'vehicle_id': vehicle.pk,
                'customer_id': vehicle.customer_id,
                'customer_created': customer_created,
                'visit': VisitSerializer(
""",
    "customer response fields",
)


# Write only after every replacement has passed.
path.write_text(source, encoding="utf-8")

print("SUCCESS: Customer handling added to the check-in workflow.")
